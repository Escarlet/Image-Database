import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dataDir = path.join(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'images.db');

export const db = new Database(dbPath);

export function ensureSchema() {
	db.prepare(`
		CREATE TABLE IF NOT EXISTS images (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			filename TEXT NOT NULL,
			originalName TEXT NOT NULL,
			hash TEXT NOT NULL UNIQUE,
			createdAt INTEGER NOT NULL
		);
	`).run();

	db.prepare(`
		CREATE TABLE IF NOT EXISTS tags (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE,
			thumbnailImageId INTEGER
		);
	`).run();

	db.prepare(`
		CREATE TABLE IF NOT EXISTS image_tags (
			imageId INTEGER NOT NULL,
			tagId INTEGER NOT NULL,
			PRIMARY KEY (imageId, tagId)
		);
	`).run();

	// helpful indexes
	db.prepare('CREATE INDEX IF NOT EXISTS idx_images_createdAt ON images (createdAt DESC)').run();
	db.prepare('CREATE INDEX IF NOT EXISTS idx_image_tags_tagId ON image_tags (tagId)').run();
	db.prepare('CREATE INDEX IF NOT EXISTS idx_image_tags_imageId ON image_tags (imageId)').run();
	
	// ------ MIGRATION: add tags.group_name if missing ------
	const cols = db.prepare(`PRAGMA table_info('tags');`).all() as Array<{ name: string }>;
	const hasGroupName = cols.some(c => c.name === 'group_name');
	if (!hasGroupName) {
	  db.prepare(`ALTER TABLE tags ADD COLUMN group_name TEXT;`).run();
	}
}


