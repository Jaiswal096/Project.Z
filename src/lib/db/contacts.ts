import crypto from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import { SupabaseContactRepository } from './supabase-repository';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/db/contacts.ts is server-only.');
}

export type RoleBucket =
  | 'champion'
  | 'economic_buyer'
  | 'technical_evaluator'
  | 'compliance_security';

export type EmailStatus = 'verified' | 'mx_verified' | 'extrapolated' | 'unverified';

export type ContactKind = 'person' | 'role_target';

export interface DecisionMakerRecord {
  id: string;
  companyId: string;
  contactKind: ContactKind;
  fullName: string | null;
  jobTitle: string;
  roleBucket: RoleBucket;
  workEmail: string | null;
  emailStatus: EmailStatus;
  phone: string | null;
  linkedinUrl: string | null;
  sourceProvider: 'apollo' | 'hunter' | 'dns_mx_directory';
  mxProvider: string | null;
  confidenceScore: number;
  enrichedAt: string;
}

export interface DecisionMakerInput {
  contactKind: ContactKind;
  fullName?: string | null;
  jobTitle: string;
  roleBucket: RoleBucket;
  workEmail?: string | null;
  emailStatus: EmailStatus;
  phone?: string | null;
  linkedinUrl?: string | null;
  sourceProvider: 'apollo' | 'hunter' | 'dns_mx_directory';
  mxProvider?: string | null;
  confidenceScore: number;
}

export interface ContactRepository {
  listByCompany(companyId: string): Promise<DecisionMakerRecord[]>;
  replaceCompanyContacts(
    companyId: string,
    contacts: DecisionMakerInput[]
  ): Promise<DecisionMakerRecord[]>;
}

/* oxlint-disable eslint/no-underscore-dangle -- shares globalThis handle key with src/lib/db/repository.ts */
const globalForDb = globalThis as unknown as {
  __revIntelSqlite?: Database.Database;
  revIntelContactsBootstrapped?: boolean;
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

  if (!globalForDb.revIntelContactsBootstrapped) {
    globalForDb.__revIntelSqlite.exec(`
      CREATE TABLE IF NOT EXISTS decision_makers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        contact_kind TEXT NOT NULL CHECK(contact_kind IN ('person', 'role_target')),
        full_name TEXT,
        job_title TEXT NOT NULL,
        role_bucket TEXT NOT NULL CHECK(role_bucket IN ('champion', 'economic_buyer', 'technical_evaluator', 'compliance_security')),
        work_email TEXT,
        email_status TEXT NOT NULL CHECK(email_status IN ('verified', 'mx_verified', 'extrapolated', 'unverified')),
        phone TEXT,
        linkedin_url TEXT,
        source_provider TEXT NOT NULL CHECK(source_provider IN ('apollo', 'hunter', 'dns_mx_directory')),
        mx_provider TEXT,
        confidence_score REAL NOT NULL DEFAULT 0.75 CHECK(confidence_score >= 0.0 AND confidence_score <= 1.0),
        enriched_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_decision_makers_company ON decision_makers(company_id, confidence_score DESC);
    `);
    globalForDb.revIntelContactsBootstrapped = true;
  }

  return globalForDb.__revIntelSqlite;
}
/* oxlint-enable eslint/no-underscore-dangle */

function mapContactRow(rawRow: unknown): DecisionMakerRecord {
  const row = rawRow as Record<string, unknown>;
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    contactKind: row.contact_kind as ContactKind,
    fullName: (row.full_name as string | null) ?? null,
    jobTitle: String(row.job_title),
    roleBucket: row.role_bucket as RoleBucket,
    workEmail: (row.work_email as string | null) ?? null,
    emailStatus: row.email_status as EmailStatus,
    phone: (row.phone as string | null) ?? null,
    linkedinUrl: (row.linkedin_url as string | null) ?? null,
    sourceProvider: row.source_provider as DecisionMakerRecord['sourceProvider'],
    mxProvider: (row.mx_provider as string | null) ?? null,
    confidenceScore: Number(row.confidence_score),
    enrichedAt: String(row.enriched_at)
  };
}

class SqliteContactRepository implements ContactRepository {
  private get db(): Database.Database {
    return getSqliteDb();
  }

  async listByCompany(companyId: string): Promise<DecisionMakerRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT *
         FROM decision_makers
         WHERE company_id = ?
         ORDER BY
           CASE contact_kind WHEN 'person' THEN 0 ELSE 1 END ASC,
           confidence_score DESC,
           enriched_at DESC`
      )
      .all(companyId);
    return rows.map(mapContactRow);
  }

  async replaceCompanyContacts(
    companyId: string,
    contacts: DecisionMakerInput[]
  ): Promise<DecisionMakerRecord[]> {
    const nowIso = new Date().toISOString();
    const deleteStmt = this.db.prepare('DELETE FROM decision_makers WHERE company_id = ?');
    const insertStmt = this.db.prepare(
      `INSERT INTO decision_makers (
         id, company_id, contact_kind, full_name, job_title, role_bucket,
         work_email, email_status, phone, linkedin_url, source_provider,
         mx_provider, confidence_score, enriched_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const tx = this.db.transaction((rows: DecisionMakerInput[]) => {
      deleteStmt.run(companyId);
      const seenKeys = new Set<string>();
      for (const item of rows) {
        const dedupeKey = `${item.contactKind}:${(item.workEmail ?? '').toLowerCase()}:${(item.fullName ?? '').toLowerCase()}:${item.jobTitle.toLowerCase()}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        insertStmt.run(
          `ct_${crypto.randomBytes(8).toString('hex')}`,
          companyId,
          item.contactKind,
          item.fullName?.trim() || null,
          item.jobTitle.trim(),
          item.roleBucket,
          item.workEmail?.trim().toLowerCase() || null,
          item.emailStatus,
          item.phone?.trim() || null,
          item.linkedinUrl?.trim() || null,
          item.sourceProvider,
          item.mxProvider?.trim() || null,
          Math.min(1, Math.max(0, Number(item.confidenceScore.toFixed(2)))),
          nowIso
        );
      }
    });

    tx(contacts);
    return this.listByCompany(companyId);
  }
}

let cachedContactRepo: ContactRepository | null = null;

export function getContactRepository(): ContactRepository {
  if (!cachedContactRepo) {
    const backend = (process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase();
    if (backend === 'supabase') {
      cachedContactRepo = new SupabaseContactRepository();
    } else if (backend === 'sqlite') {
      cachedContactRepo = new SqliteContactRepository();
    } else {
      throw new Error(`Unsupported DB_BACKEND="${backend}" for ContactRepository.`);
    }
  }
  return cachedContactRepo;
}
