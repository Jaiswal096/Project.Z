import crypto from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import { SupabaseWatcherRepository } from './supabase-repository';
import type { BuyingWindow, Company, ProspectListItem, Vertical, WindowStatus } from './types';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/db/watchers.ts is server-only.');
}

export const VALID_SIGNAL_TYPES = [
  'fda_510k_clearance',
  'fda_de_novo_grant',
  'fda_pma_approval',
  'clinical_trial_phase3',
  'clinical_trial_phase2',
  'federal_contract_award',
  'trust_center_live',
  'dns_security_identity_stack',
  'dns_cloud_infra_footprint',
  'github_iac_adoption',
  'github_security_compliance',
  'github_ai_agent_infra',
  'federal_contract_expiration_trap',
  'federal_contract_renewal_trap',
  'fda_recall_displacement',
  'fda_cgmp_enforcement_displacement',
  'fda_warning_letter',
  'fda_warning_letter_displacement'
] as const;

export interface WatcherRuleSpec {
  verticals: Vertical[];
  signalTypes: string[];
  statuses: WindowStatus[];
  minConfidence: number;
  minSignalCount: number;
  maxDaysSinceLatestSignal: number;
  states: string[];
  keywords: string[];
  explanation: string;
}

export interface WatcherRuleRecord {
  id: string;
  workspaceId: string;
  name: string;
  naturalLanguagePrompt: string;
  compiledSpec: WatcherRuleSpec;
  deliveryChannel: 'none' | 'slack' | 'webhook';
  deliveryTarget: string | null;
  isActive: boolean;
  matchCount: number;
  lastEvaluatedAt: string | null;
  lastNotifiedAt?: string | null;
  createdAt: string;
}

export interface WatcherMatchItem extends ProspectListItem {
  matchReasons: string[];
}

export interface WatcherEvaluationResult {
  totalMatches: number;
  evaluatedAt: string;
  latencyMs: number;
  matches: WatcherMatchItem[];
}

export interface WatcherRepository {
  listRules(workspaceId?: string): Promise<WatcherRuleRecord[]>;
  getRule(id: string, workspaceId?: string): Promise<WatcherRuleRecord | null>;
  createRule(input: {
    workspaceId?: string;
    name: string;
    naturalLanguagePrompt: string;
    compiledSpec: WatcherRuleSpec;
    deliveryChannel?: 'none' | 'slack' | 'webhook';
    deliveryTarget?: string | null;
  }): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult }>;
  toggleRule(
    id: string,
    isActive: boolean,
    workspaceId?: string
  ): Promise<WatcherRuleRecord | null>;
  deleteRule(id: string, workspaceId?: string): Promise<boolean>;
  evaluateRuleSpec(spec: WatcherRuleSpec, limit?: number): Promise<WatcherEvaluationResult>;
  refreshRuleMatchCount(
    id: string,
    workspaceId?: string
  ): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult } | null>;
}

/* oxlint-disable eslint/no-underscore-dangle -- shares globalThis handle key with src/lib/db/repository.ts */
const globalForDb = globalThis as unknown as {
  __revIntelSqlite?: Database.Database;
  revIntelWatchersBootstrapped?: boolean;
};

function getSqliteDb(): Database.Database {
  if (!globalForDb.__revIntelSqlite) {
    const dbPath = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      process.env.SQLITE_DB_PATH ?? './data/local.db'
    );
    const conn = new Database(dbPath, { fileMustExist: true });
    conn.pragma('journal_mode = WAL');
    conn.pragma('foreign_keys = ON');
    conn.pragma('busy_timeout = 5000');
    globalForDb.__revIntelSqlite = conn;
  }

  if (!globalForDb.revIntelWatchersBootstrapped) {
    globalForDb.__revIntelSqlite.exec(`
      CREATE TABLE IF NOT EXISTS watcher_rules (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'ws_demo_sandbox',
        name TEXT NOT NULL,
        natural_language_prompt TEXT NOT NULL,
        compiled_spec_json TEXT NOT NULL,
        delivery_channel TEXT NOT NULL DEFAULT 'none' CHECK(delivery_channel IN ('none', 'slack', 'webhook')),
        delivery_target TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        match_count INTEGER NOT NULL DEFAULT 0,
        last_evaluated_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const cols = globalForDb.__revIntelSqlite
      .prepare('PRAGMA table_info(watcher_rules)')
      .all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'workspace_id')) {
      globalForDb.__revIntelSqlite.exec(
        "ALTER TABLE watcher_rules ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'ws_demo_sandbox';"
      );
    }

    globalForDb.__revIntelSqlite.exec(`
      CREATE INDEX IF NOT EXISTS idx_watcher_rules_active ON watcher_rules(is_active, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_watcher_rules_workspace ON watcher_rules(workspace_id, is_active, created_at DESC);
    `);
    globalForDb.revIntelWatchersBootstrapped = true;
  }

  return globalForDb.__revIntelSqlite;
}
/* oxlint-enable eslint/no-underscore-dangle */

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapWatcherRow(row: any): WatcherRuleRecord {
  let spec: WatcherRuleSpec;
  try {
    spec = JSON.parse(String(row.compiled_spec_json)) as WatcherRuleSpec;
  } catch {
    spec = {
      verticals: ['healthcare', 'tech_infra', 'public_infra'],
      signalTypes: [],
      statuses: ['open', 'closing'],
      minConfidence: 0.7,
      minSignalCount: 1,
      maxDaysSinceLatestSignal: 180,
      states: [],
      keywords: [],
      explanation: 'Fallback watcher specification.'
    };
  }

  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? 'ws_demo_sandbox'),
    name: String(row.name),
    naturalLanguagePrompt: String(row.natural_language_prompt),
    compiledSpec: spec,
    deliveryChannel: (row.delivery_channel as 'none' | 'slack' | 'webhook') ?? 'none',
    deliveryTarget: (row.delivery_target as string | null) ?? null,
    isActive: Boolean(row.is_active),
    matchCount: Number(row.match_count ?? 0),
    lastEvaluatedAt: (row.last_evaluated_at as string | null) ?? null,
    lastNotifiedAt: (row.last_notified_at as string | null) ?? null,
    createdAt: String(row.created_at)
  };
}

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
    id: row.window_id,
    companyId: row.company_id,
    status: row.status as WindowStatus,
    windowOpenDate: row.window_open_date,
    windowCloseDate: row.window_close_date,
    whyNow: row.why_now,
    confidenceScore: Number(row.confidence_score),
    citedEventIds: safeJsonArray(row.cited_event_ids),
    decisionMakerRoles: safeJsonArray(row.decision_maker_roles),
    createdAt: row.window_created_at,
    updatedAt: row.window_updated_at
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const US_STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: 'AL',
  alaska: 'AK',
  arizona: 'AZ',
  arkansas: 'AR',
  california: 'CA',
  colorado: 'CO',
  connecticut: 'CT',
  delaware: 'DE',
  florida: 'FL',
  georgia: 'GA',
  hawaii: 'HI',
  idaho: 'ID',
  illinois: 'IL',
  indiana: 'IN',
  iowa: 'IA',
  kansas: 'KS',
  kentucky: 'KY',
  louisiana: 'LA',
  maine: 'ME',
  maryland: 'MD',
  massachusetts: 'MA',
  michigan: 'MI',
  minnesota: 'MN',
  mississippi: 'MS',
  missouri: 'MO',
  montana: 'MT',
  nebraska: 'NE',
  nevada: 'NV',
  'new hampshire': 'NH',
  'new jersey': 'NJ',
  'new mexico': 'NM',
  'new york': 'NY',
  'north carolina': 'NC',
  'north dakota': 'ND',
  ohio: 'OH',
  oklahoma: 'OK',
  oregon: 'OR',
  pennsylvania: 'PA',
  'rhode island': 'RI',
  'south carolina': 'SC',
  'south dakota': 'SD',
  tennessee: 'TN',
  texas: 'TX',
  utah: 'UT',
  vermont: 'VT',
  virginia: 'VA',
  washington: 'WA',
  'west virginia': 'WV',
  wisconsin: 'WI',
  wyoming: 'WY',
  'district of columbia': 'DC'
};

function normalizeStateCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().toLowerCase();
  if (cleaned.length === 2) return cleaned.toUpperCase();
  return US_STATE_NAME_TO_CODE[cleaned] ?? cleaned.toUpperCase();
}

class SqliteWatcherRepository implements WatcherRepository {
  private get db(): Database.Database {
    return getSqliteDb();
  }

  async listRules(workspaceId = 'ws_demo_sandbox'): Promise<WatcherRuleRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM watcher_rules WHERE workspace_id = ? ORDER BY is_active DESC, created_at DESC'
      )
      .all(workspaceId);
    return rows.map(mapWatcherRow);
  }

  async getRule(id: string, workspaceId = 'ws_demo_sandbox'): Promise<WatcherRuleRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM watcher_rules WHERE id = ? AND workspace_id = ?')
      .get(id, workspaceId);
    return row ? mapWatcherRow(row) : null;
  }

  async evaluateRuleSpec(spec: WatcherRuleSpec, limit = 25): Promise<WatcherEvaluationResult> {
    const t0 = Date.now();
    const verticals: Vertical[] =
      spec.verticals.length > 0 ? spec.verticals : ['healthcare', 'tech_infra', 'public_infra'];
    const statuses: WindowStatus[] = spec.statuses.length > 0 ? spec.statuses : ['open', 'closing'];

    const vPlaceholders = verticals.map(() => '?').join(', ');
    const sPlaceholders = statuses.map(() => '?').join(', ');

    const candidateRows = this.db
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
           w.updated_at AS window_updated_at
         FROM buying_windows w
         INNER JOIN companies c ON c.id = w.company_id
         WHERE c.vertical IN (${vPlaceholders})
           AND w.status IN (${sPlaceholders})
           AND w.confidence_score >= ?
         ORDER BY w.confidence_score DESC, w.updated_at DESC`
      )
      .all(...verticals, ...statuses, spec.minConfidence) as Array<Record<string, unknown>>;

    const signalsStmt = this.db.prepare(
      `SELECT id, signal_type, event_date, title, summary, source_url
       FROM signal_events
       WHERE company_id = ?
       ORDER BY event_date DESC`
    );

    const allowedStates = new Set(spec.states.map((st) => normalizeStateCode(st)).filter(Boolean));
    const allowedSignalTypes = new Set(
      spec.signalTypes.map((st) => st.trim().toLowerCase()).filter(Boolean)
    );
    const keywords = spec.keywords.map((kw) => kw.trim().toLowerCase()).filter(Boolean);
    const nowMs = Date.now();

    const matchedAll: WatcherMatchItem[] = [];

    for (const row of candidateRows) {
      const company = mapCompany(row);
      const activeWindow = mapWindow(row);
      const reasons: string[] = [];

      // 1. State filter (if specified)
      if (allowedStates.size > 0) {
        const compState = normalizeStateCode(company.hqState);
        if (!compState || !allowedStates.has(compState)) continue;
        reasons.push(`HQ/Performance state: ${compState}`);
      }

      const rawSignals = signalsStmt.all(company.id) as Array<{
        id: string;
        signal_type: string;
        event_date: string;
        title: string;
        summary: string;
        source_url: string;
      }>;

      // 2. Minimum signal volume gate
      if (rawSignals.length < Math.max(1, spec.minSignalCount)) continue;
      if (spec.minSignalCount > 1) {
        reasons.push(`${rawSignals.length} corroborated signals`);
      }

      // 3. Recency gate
      const latestEventDate = rawSignals[0]?.event_date ?? null;
      if (latestEventDate && spec.maxDaysSinceLatestSignal > 0) {
        const latestMs = Date.parse(`${latestEventDate.slice(0, 10)}T00:00:00Z`);
        const ageDays = Number.isFinite(latestMs)
          ? Math.max(0, Math.floor((nowMs - latestMs) / 86_400_000))
          : 0;
        if (ageDays > spec.maxDaysSinceLatestSignal) continue;
        reasons.push(`Latest trigger ${ageDays}d ago`);
      }

      // 4. Signal type gate
      if (allowedSignalTypes.size > 0) {
        const matchingTypes = Array.from(
          new Set(
            rawSignals
              .map((s) => s.signal_type)
              .filter((t) => allowedSignalTypes.has(t.toLowerCase()))
          )
        );
        if (matchingTypes.length === 0) continue;
        reasons.push(`Signal match: ${matchingTypes.join(', ')}`);
      }

      // 5. Keyword gate (matches if ANY requested domain keyword hits company, why_now, or signal text)
      if (keywords.length > 0) {
        const haystack = [
          company.canonicalName,
          company.domain ?? '',
          activeWindow.whyNow,
          ...rawSignals.map((s) => `${s.title} ${s.summary}`)
        ]
          .join(' ')
          .toLowerCase();

        const hits = keywords.filter((kw) => haystack.includes(kw));
        if (hits.length === 0) continue;
        reasons.push(`Keyword match: ${hits.slice(0, 3).join(', ')}`);
      }

      reasons.push(`Confidence ${Math.round(activeWindow.confidenceScore * 100)}%`);

      matchedAll.push({
        company,
        activeWindow,
        signalCount: rawSignals.length,
        latestEventDate,
        recentSignals: rawSignals.slice(0, 3).map((s) => ({
          id: s.id,
          signalType: s.signal_type,
          eventDate: s.event_date,
          title: s.title,
          sourceUrl: s.source_url
        })),
        matchReasons: reasons
      });
    }

    return {
      totalMatches: matchedAll.length,
      evaluatedAt: new Date().toISOString(),
      latencyMs: Date.now() - t0,
      matches: matchedAll.slice(0, Math.max(1, Math.min(50, limit)))
    };
  }

  async createRule(input: {
    workspaceId?: string;
    name: string;
    naturalLanguagePrompt: string;
    compiledSpec: WatcherRuleSpec;
    deliveryChannel?: 'none' | 'slack' | 'webhook';
    deliveryTarget?: string | null;
  }): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult }> {
    const id = `wch_${crypto.randomBytes(8).toString('hex')}`;
    const workspaceId = input.workspaceId ?? 'ws_demo_sandbox';
    const evaluation = await this.evaluateRuleSpec(input.compiledSpec, 25);

    this.db
      .prepare(
        `INSERT INTO watcher_rules (
           id, workspace_id, name, natural_language_prompt, compiled_spec_json,
           delivery_channel, delivery_target, is_active, match_count, last_evaluated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        workspaceId,
        input.name.trim(),
        input.naturalLanguagePrompt.trim(),
        JSON.stringify(input.compiledSpec),
        input.deliveryChannel ?? 'none',
        input.deliveryTarget?.trim() || null,
        evaluation.totalMatches,
        evaluation.evaluatedAt
      );

    const rule = (await this.getRule(id, workspaceId))!;
    return { rule, evaluation };
  }

  async toggleRule(
    id: string,
    isActive: boolean,
    workspaceId = 'ws_demo_sandbox'
  ): Promise<WatcherRuleRecord | null> {
    const info = this.db
      .prepare('UPDATE watcher_rules SET is_active = ? WHERE id = ? AND workspace_id = ?')
      .run(isActive ? 1 : 0, id, workspaceId);
    if (info.changes === 0) return null;
    return this.getRule(id, workspaceId);
  }

  async deleteRule(id: string, workspaceId = 'ws_demo_sandbox'): Promise<boolean> {
    const info = this.db
      .prepare('DELETE FROM watcher_rules WHERE id = ? AND workspace_id = ?')
      .run(id, workspaceId);
    return info.changes > 0;
  }

  async refreshRuleMatchCount(
    id: string,
    workspaceId = 'ws_demo_sandbox'
  ): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult } | null> {
    const existing = await this.getRule(id, workspaceId);
    if (!existing) return null;

    const evaluation = await this.evaluateRuleSpec(existing.compiledSpec, 25);
    this.db
      .prepare(
        'UPDATE watcher_rules SET match_count = ?, last_evaluated_at = ? WHERE id = ? AND workspace_id = ?'
      )
      .run(evaluation.totalMatches, evaluation.evaluatedAt, id, workspaceId);

    const updated = (await this.getRule(id, workspaceId))!;
    return { rule: updated, evaluation };
  }
}

let cachedWatcherRepo: WatcherRepository | null = null;

export function getWatcherRepository(): WatcherRepository {
  if (!cachedWatcherRepo) {
    const backend = (process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase();
    if (backend === 'supabase') {
      cachedWatcherRepo = new SupabaseWatcherRepository();
    } else if (backend === 'sqlite') {
      cachedWatcherRepo = new SqliteWatcherRepository();
    } else {
      throw new Error(`Unsupported DB_BACKEND="${backend}" for WatcherRepository.`);
    }
  }
  return cachedWatcherRepo;
}
