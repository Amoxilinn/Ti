import type Database from 'better-sqlite3'
import { settingsSchema } from '@yanti/shared'
const stamps = 'created_at TEXT NOT NULL, updated_at TEXT NOT NULL'
const owner = 'subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE'
const chapter = 'chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL'
const progress = `mastery TEXT DEFAULT 'unlearned', tags_json TEXT DEFAULT '[]', personal_note TEXT DEFAULT '',
 review_count INTEGER DEFAULT 0, interval_days REAL DEFAULT 0, next_review_at TEXT, last_reviewed_at TEXT`
export const tables = [
  'subjects',
  'chapters',
  'knowledge_points',
  'questions',
  'question_knowledge',
  'papers',
  'paper_questions',
  'exam_sessions',
  'attempts',
  'app_settings',
] as const
export function migrate(db: Database.Database) {
  db.transaction(() => {
    db.exec(`
 CREATE TABLE IF NOT EXISTS subjects (id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT,exam_date TEXT,sort_order INTEGER DEFAULT 0,${stamps});
 CREATE TABLE IF NOT EXISTS chapters (id TEXT PRIMARY KEY,${owner},title TEXT NOT NULL,sort_order INTEGER DEFAULT 0,description TEXT,${stamps});
 CREATE TABLE IF NOT EXISTS knowledge_points (id TEXT PRIMARY KEY,${owner},${chapter},title TEXT NOT NULL,content TEXT NOT NULL,importance INTEGER DEFAULT 2,${progress},${stamps});
 CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY,${owner},${chapter},parent_id TEXT REFERENCES questions(id) ON DELETE CASCADE,
 sub_order INTEGER DEFAULT 0,type TEXT NOT NULL,content TEXT NOT NULL,options_json TEXT DEFAULT '[]',answer_json TEXT,scoring_points_json TEXT DEFAULT '[]',explanation TEXT DEFAULT '',difficulty INTEGER DEFAULT 2,default_score REAL DEFAULT 2,source TEXT DEFAULT '',is_favorite INTEGER DEFAULT 0,wrong_count INTEGER DEFAULT 0,consecutive_correct INTEGER DEFAULT 0,in_wrong_book INTEGER DEFAULT 0,content_hash TEXT,${progress},${stamps});
 CREATE TABLE IF NOT EXISTS question_knowledge (question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,knowledge_id TEXT NOT NULL REFERENCES knowledge_points(id) ON DELETE CASCADE,PRIMARY KEY(question_id,knowledge_id));
 CREATE TABLE IF NOT EXISTS papers (id TEXT PRIMARY KEY,${owner},title TEXT NOT NULL,description TEXT DEFAULT '',duration_minutes INTEGER DEFAULT 120,total_score REAL DEFAULT 100,partial_multiple_credit INTEGER DEFAULT 1,${stamps});
 CREATE TABLE IF NOT EXISTS paper_questions (id TEXT PRIMARY KEY,paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,sort_order INTEGER DEFAULT 0,score REAL NOT NULL,UNIQUE(paper_id,question_id));
 CREATE TABLE IF NOT EXISTS exam_sessions (id TEXT PRIMARY KEY,subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,paper_id TEXT REFERENCES papers(id) ON DELETE SET NULL,mode TEXT NOT NULL,title TEXT NOT NULL,status TEXT DEFAULT 'in_progress',started_at TEXT,submitted_at TEXT,duration_seconds INTEGER DEFAULT 0,total_score REAL DEFAULT 0,earned_score REAL DEFAULT 0,config_json TEXT DEFAULT '{}');
 CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY,session_id TEXT REFERENCES exam_sessions(id) ON DELETE CASCADE,question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,user_answer_json TEXT,result TEXT,self_rating TEXT,checked_points_json TEXT DEFAULT '[]',earned_score REAL DEFAULT 0,max_score REAL DEFAULT 0,created_at TEXT,UNIQUE(session_id,question_id));
 CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY,value_json TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS chapter_order ON chapters(subject_id,sort_order);
 CREATE INDEX IF NOT EXISTS knowledge_chapter ON knowledge_points(subject_id,chapter_id);
 CREATE INDEX IF NOT EXISTS knowledge_due ON knowledge_points(next_review_at);
 CREATE INDEX IF NOT EXISTS question_chapter ON questions(subject_id,chapter_id,type);
 CREATE INDEX IF NOT EXISTS question_hash ON questions(subject_id,content_hash);
 CREATE INDEX IF NOT EXISTS question_children ON questions(parent_id,sub_order);
 CREATE INDEX IF NOT EXISTS question_due ON questions(next_review_at);
 CREATE INDEX IF NOT EXISTS wrong_book ON questions(subject_id,in_wrong_book);
 CREATE INDEX IF NOT EXISTS knowledge_links ON question_knowledge(knowledge_id);
 CREATE INDEX IF NOT EXISTS paper_subject ON papers(subject_id);
 CREATE INDEX IF NOT EXISTS paper_order ON paper_questions(paper_id,sort_order);
 CREATE INDEX IF NOT EXISTS paper_item ON paper_questions(question_id);
 CREATE INDEX IF NOT EXISTS history ON exam_sessions(subject_id,mode,started_at);
 CREATE INDEX IF NOT EXISTS question_history ON attempts(question_id,created_at);
 CREATE TRIGGER IF NOT EXISTS refresh_total AFTER DELETE ON paper_questions BEGIN
 UPDATE papers SET total_score=COALESCE((SELECT SUM(score) FROM paper_questions WHERE paper_id=OLD.paper_id),0) WHERE id=OLD.paper_id; END;
 PRAGMA user_version=1;`)
    const insert = db.prepare('INSERT OR IGNORE INTO app_settings VALUES (?,?)')
    for (const [key, val] of Object.entries(settingsSchema.parse({})))
      insert.run(key, JSON.stringify(val))
  })()
}
