import path from 'node:path';
import Database from 'better-sqlite3';
import { SupabaseRevenueIntelRepository } from './supabase-repository';
import { extractWarningMetadata } from './warning-metadata';
import type {
  AccountDossier,
  BuyingWindow,
  Company,
  CompanyAlias,
  IcpMatchQuery,
  PaginatedProspects,
  ProspectListItem,
  ProspectQueryParams,
  ReasoningTrace,
  RevenueIntelRepository,
  SignalEvent,
  Vertical,
  WindowStatus
} from './types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/db/repository.ts is server-only and cannot be imported in client components.'
  );
}

const globalForDb = globalThis as unknown as {
  revIntelSqlite?: Database.Database;
};

function getSqliteConnection(): Database.Database {
  if (!globalForDb.revIntelSqlite) {
    const dbPath = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      process.env.SQLITE_DB_PATH ?? './data/local.db'
    );
    const conn = new Database(dbPath, { fileMustExist: true });
    conn.pragma('journal_mode = WAL');
    conn.pragma('foreign_keys = ON');
    conn.pragma('busy_timeout = 5000');
    globalForDb.revIntelSqlite = conn;
  }
  return globalForDb.revIntelSqlite;
}

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapCompany(row: any): Company {
  return {
    id: row.id,
    canonicalName: row.canonical_name,
    normalizedName: row.normalized_name,
    domain: row.domain ?? null,
    vertical: row.vertical as Vertical,
    hqCity: row.hq_city ?? null,
    hqState: row.hq_state ?? null,
    ueiOrEin: row.uei_or_ein ?? null,
    employeeBand: row.employee_band ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapWindow(row: any): BuyingWindow {
  return {
    id: row.window_id ?? row.id,
    companyId: row.company_id,
    status: row.status as WindowStatus,
    windowOpenDate: row.window_open_date,
    windowCloseDate: row.window_close_date,
    whyNow: row.why_now,
    confidenceScore: Number(row.confidence_score),
    citedEventIds: safeJsonArray(row.cited_event_ids),
    decisionMakerRoles: safeJsonArray(row.decision_maker_roles),
    createdAt: row.window_created_at ?? row.created_at,
    updatedAt: row.window_updated_at ?? row.updated_at
  };
}

function mapSignal(row: any): SignalEvent {
  return {
    id: row.id,
    companyId: row.company_id,
    vertical: row.vertical as Vertical,
    signalType: row.signal_type,
    eventDate: row.event_date,
    title: row.title,
    summary: row.summary,
    sourceUrl: row.source_url,
    ingestedAt: row.ingested_at,
    warningMetadata: extractWarningMetadata(String(row.signal_type), row.raw_payload)
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

class SqliteRevenueIntelRepository implements RevenueIntelRepository {
  private get db(): Database.Database {
    return getSqliteConnection();
  }

  async listProspects(params: ProspectQueryParams): Promise<PaginatedProspects> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
    const offset = (page - 1) * pageSize;

    const where: string[] = [];
    const bindings: unknown[] = [];
    const targetVertical: Vertical = params.vertical ?? 'healthcare';

    where.push('c.vertical = ?');
    bindings.push(targetVertical);
    if (params.status) {
      where.push('w.status = ?');
      bindings.push(params.status);
    }
    if (typeof params.minConfidence === 'number') {
      where.push('w.confidence_score >= ?');
      bindings.push(params.minConfidence);
    }
    if (params.search?.trim()) {
      const term = `%${params.search.trim().toLowerCase()}%`;
      where.push(
        "(lower(c.canonical_name) LIKE ? OR lower(w.why_now) LIKE ? OR lower(COALESCE(c.domain, '')) LIKE ?)"
      );
      bindings.push(term, term, term);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM buying_windows w
         INNER JOIN companies c ON c.id = w.company_id
         ${whereSql}`
      )
      .get(...bindings) as { total: number };

    const rows = this.db
      .prepare(
        `SELECT
           c.*,
           w.id AS window_id,
           w.company_id,
           w.status,
           w.window_open_date,
           w.window_close_date,
           w.why_now,
           w.confidence_score,
           w.cited_event_ids,
           w.decision_maker_roles,
           w.created_at AS window_created_at,
           w.updated_at AS window_updated_at,
           (SELECT COUNT(*) FROM signal_events s WHERE s.company_id = c.id) AS signal_count,
           (SELECT MAX(s.event_date) FROM signal_events s WHERE s.company_id = c.id) AS latest_event_date
         FROM buying_windows w
         INNER JOIN companies c ON c.id = w.company_id
         ${whereSql}
         ORDER BY w.confidence_score DESC, w.updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...bindings, pageSize, offset) as Array<Record<string, unknown>>;

    const recentStmt = this.db.prepare(
      `SELECT id, signal_type, event_date, title, source_url, raw_payload
       FROM signal_events
       WHERE company_id = ?
       ORDER BY event_date DESC
       LIMIT 3`
    );

    const items: ProspectListItem[] = rows.map((row) => {
      const company = mapCompany(row);
      const recent = recentStmt.all(company.id) as Array<Record<string, string>>;
      return {
        company,
        activeWindow: mapWindow(row),
        signalCount: Number(row.signal_count ?? 0),
        latestEventDate: (row.latest_event_date as string | null) ?? null,
        recentSignals: recent.map((s) => ({
          id: s.id,
          signalType: s.signal_type,
          eventDate: s.event_date,
          title: s.title,
          sourceUrl: s.source_url,
          warningMetadata: extractWarningMetadata(s.signal_type, s.raw_payload)
        }))
      };
    });

    return { items, total: countRow.total, page, pageSize };
  }

  async getAccountDossier(companyId: string): Promise<AccountDossier | null> {
    const companyRow = this.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
    if (!companyRow) return null;

    const aliasRows = this.db
      .prepare('SELECT * FROM company_aliases WHERE company_id = ? ORDER BY match_confidence DESC')
      .all(companyId) as Array<Record<string, unknown>>;

    const signalRows = this.db
      .prepare('SELECT * FROM signal_events WHERE company_id = ? ORDER BY event_date DESC')
      .all(companyId);

    const windowRows = this.db
      .prepare(
        'SELECT * FROM buying_windows WHERE company_id = ? ORDER BY confidence_score DESC, updated_at DESC'
      )
      .all(companyId);

    const traceRows = this.db
      .prepare(
        `SELECT t.*
         FROM reasoning_traces t
         INNER JOIN buying_windows w ON w.id = t.buying_window_id
         WHERE w.company_id = ?
         ORDER BY t.created_at DESC`
      )
      .all(companyId) as Array<Record<string, unknown>>;

    const aliases: CompanyAlias[] = aliasRows.map((r) => ({
      id: String(r.id),
      companyId: String(r.company_id),
      rawName: String(r.raw_name),
      rawAddress: (r.raw_address as string | null) ?? null,
      sourceSystem: String(r.source_system),
      matchConfidence: Number(r.match_confidence),
      createdAt: String(r.created_at)
    }));

    const traces: ReasoningTrace[] = traceRows.map((r) => ({
      id: String(r.id),
      buyingWindowId: String(r.buying_window_id),
      modelVersion: String(r.model_version),
      inputEventIds: safeJsonArray(String(r.input_event_ids)),
      stepByStepLogic: String(r.step_by_step_logic),
      tokenCount: Number(r.token_count ?? 0),
      createdAt: String(r.created_at)
    }));

    return {
      company: mapCompany(companyRow),
      aliases,
      signals: signalRows.map(mapSignal),
      windows: windowRows.map(mapWindow),
      traces
    };
  }

  async matchAccountsForIcp(query: IcpMatchQuery): Promise<ProspectListItem[]> {
    const limit = Math.min(10, Math.max(1, query.limit ?? 3));
    const verticals = query.verticals.length > 0 ? query.verticals : (['healthcare'] as Vertical[]);
    const placeholders = verticals.map(() => '?').join(', ');

    const candidates = this.db
      .prepare(
        `SELECT
           c.*,
           w.id AS window_id,
           w.company_id,
           w.status,
           w.window_open_date,
           w.window_close_date,
           w.why_now,
           w.confidence_score,
           w.cited_event_ids,
           w.decision_maker_roles,
           w.created_at AS window_created_at,
           w.updated_at AS window_updated_at,
           (SELECT COUNT(*) FROM signal_events s WHERE s.company_id = c.id) AS signal_count,
           (SELECT MAX(s.event_date) FROM signal_events s WHERE s.company_id = c.id) AS latest_event_date
         FROM buying_windows w
         INNER JOIN companies c ON c.id = w.company_id
         WHERE w.status IN ('open', 'closing') AND c.vertical IN (${placeholders})
         ORDER BY w.confidence_score DESC
         LIMIT 50`
      )
      .all(...verticals) as Array<Record<string, unknown>>;

    const keywords = query.keywords.map((k) => k.toLowerCase().trim()).filter(Boolean);
    const recentStmt = this.db.prepare(
      `SELECT id, signal_type, event_date, title, source_url, raw_payload
       FROM signal_events WHERE company_id = ? ORDER BY event_date DESC LIMIT 3`
    );

    const scored = candidates.map((row) => {
      const company = mapCompany(row);
      const activeWindow = mapWindow(row);
      const recent = recentStmt.all(company.id) as Array<Record<string, string>>;
      const haystack =
        `${company.canonicalName} ${activeWindow.whyNow} ${recent.map((r) => r.title).join(' ')}`.toLowerCase();
      const kwHits = keywords.reduce((acc, kw) => acc + (haystack.includes(kw) ? 1 : 0), 0);
      const score = activeWindow.confidenceScore + kwHits * 0.15;

      return {
        score,
        item: {
          company,
          activeWindow,
          signalCount: Number(row.signal_count ?? 0),
          latestEventDate: (row.latest_event_date as string | null) ?? null,
          recentSignals: recent.map((s) => ({
            id: s.id,
            signalType: s.signal_type,
            eventDate: s.event_date,
            title: s.title,
            sourceUrl: s.source_url,
            warningMetadata: extractWarningMetadata(s.signal_type, s.raw_payload)
          }))
        }
      };
    });

    return scored
      .toSorted((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.item);
  }

  async getVerticalStats(): Promise<
    Record<Vertical, { companies: number; openWindows: number; signals: number }>
  > {
    const base: Record<Vertical, { companies: number; openWindows: number; signals: number }> = {
      healthcare: { companies: 0, openWindows: 0, signals: 0 },
      tech_infra: { companies: 0, openWindows: 0, signals: 0 },
      public_infra: { companies: 0, openWindows: 0, signals: 0 }
    };

    const rows = this.db
      .prepare(
        `SELECT
           c.vertical,
           COUNT(DISTINCT c.id) AS companies,
           COUNT(DISTINCT CASE WHEN w.status = 'open' THEN w.id END) AS open_windows,
           COUNT(DISTINCT s.id) AS signals
         FROM companies c
         LEFT JOIN buying_windows w ON w.company_id = c.id
         LEFT JOIN signal_events s ON s.company_id = c.id
         GROUP BY c.vertical`
      )
      .all() as Array<{
      vertical: Vertical;
      companies: number;
      open_windows: number;
      signals: number;
    }>;

    for (const r of rows) {
      if (r.vertical in base) {
        base[r.vertical] = {
          companies: Number(r.companies),
          openWindows: Number(r.open_windows),
          signals: Number(r.signals)
        };
      }
    }
    return base;
  }
}

let cachedRepo: RevenueIntelRepository | null = null;

export function getRepository(): RevenueIntelRepository {
  if (!cachedRepo) {
    const backend = (process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase();
    if (backend === 'supabase') {
      cachedRepo = new SupabaseRevenueIntelRepository();
    } else if (backend === 'sqlite') {
      cachedRepo = new SqliteRevenueIntelRepository();
    } else {
      throw new Error(`Unsupported DB_BACKEND="${backend}" for RevenueIntelRepository.`);
    }
  }
  return cachedRepo;
}
