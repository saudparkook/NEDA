// چت و تاریخچه روی سیستم مرکزی، در یک فایل SQLite.
import { DatabaseSync } from 'node:sqlite'
import type { ChatMessage, ChatSummary, HistoryItem } from '../shared/protocol'

const PAGE = 50

export class Store {
  private readonly db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS chat (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender TEXT NOT NULL, receiver TEXT NOT NULL,
        text TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS chat_pair ON chat (sender, receiver, id);
      CREATE INDEX IF NOT EXISTS chat_receiver ON chat (receiver, id);
      CREATE TABLE IF NOT EXISTS history (
        id TEXT PRIMARY KEY, at INTEGER NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS history_people (
        alert TEXT NOT NULL REFERENCES history (id) ON DELETE CASCADE,
        device TEXT NOT NULL,
        PRIMARY KEY (device, alert)
      );
    `)
  }

  addChat(from: string, to: string, text: string): ChatMessage {
    const at = Date.now()
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO chat (sender, receiver, text, at) VALUES (?, ?, ?, ?)')
      .run(from, to, text, at)
    return { id: Number(lastInsertRowid), from, to, text, at }
  }

  chat(me: string, other: string, before = Number.MAX_SAFE_INTEGER): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT id, sender AS "from", receiver AS "to", text, at FROM chat
         WHERE id < ? AND ((sender = ? AND receiver = ?) OR (sender = ? AND receiver = ?))
         ORDER BY id DESC LIMIT ${PAGE}`
      )
      .all(before, me, other, other, me)
    return rows.reverse() as unknown as ChatMessage[]
  }

  hasChatFrom(from: string, to: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM chat WHERE sender = ? AND receiver = ? LIMIT 1').get(from, to)
  }

  markSeen(me: string, other: string): void {
    this.db.prepare('UPDATE chat SET seen = 1 WHERE receiver = ? AND sender = ? AND seen = 0').run(me, other)
  }

  chatSummary(me: string): Record<string, ChatSummary> {
    const rows = this.db
      .prepare(
        `SELECT peer, MAX(id) AS lastId, SUM(unread) AS unread FROM (
           SELECT receiver AS peer, id, 0 AS unread FROM chat WHERE sender = ?
           UNION ALL
           SELECT sender AS peer, id, 1 - seen AS unread FROM chat WHERE receiver = ?
         ) GROUP BY peer`
      )
      .all(me, me) as { peer: string; lastId: number; unread: number }[]
    return Object.fromEntries(rows.map((r) => [r.peer, { lastId: r.lastId, unread: r.unread }]))
  }

  saveAlert(item: HistoryItem, senderId: string, people: string[]): void {
    this.db
      .prepare(
        `INSERT INTO history (id, at, sender, body) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET body = excluded.body`
      )
      .run(item.id, item.at, senderId, JSON.stringify(item))
    const add = this.db.prepare('INSERT OR IGNORE INTO history_people (alert, device) VALUES (?, ?)')
    for (const d of new Set([senderId, ...people])) add.run(item.id, d)
  }

  history(me: string, before = Number.MAX_SAFE_INTEGER): HistoryItem[] {
    const rows = this.db
      .prepare(
        `SELECT h.body, h.sender FROM history h JOIN history_people p ON p.alert = h.id
         WHERE p.device = ? AND h.at < ? ORDER BY h.at DESC LIMIT ${PAGE}`
      )
      .all(me, before) as { body: string; sender: string }[]
    return rows.map((r) => {
      const item = JSON.parse(r.body) as HistoryItem
      if (r.sender === me) return { ...item, mine: true }
      // گیرنده فقط جواب خودش را می‌بیند، نه جواب بقیه را
      return { ...item, mine: false, recipients: item.recipients.filter((x) => x.deviceId === me) }
    })
  }

  purge(before: number): void {
    this.db.prepare('DELETE FROM chat WHERE at < ?').run(before)
    this.db.prepare('DELETE FROM history WHERE at < ?').run(before)
  }

  close(): void {
    this.db.close()
  }
}
