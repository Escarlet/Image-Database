"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.db = void 0;
exports.ensureSchema = ensureSchema;
const better_sqlite3_1 = __importDefault(require("better-sqlite3"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const dataDir = path_1.default.join(process.cwd(), 'data');
fs_1.default.mkdirSync(dataDir, { recursive: true });
const dbPath = path_1.default.join(dataDir, 'images.db');
exports.db = new better_sqlite3_1.default(dbPath);
function ensureSchema() {
    exports.db.prepare(`
		CREATE TABLE IF NOT EXISTS images (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			filename TEXT NOT NULL,
			originalName TEXT NOT NULL,
			hash TEXT NOT NULL UNIQUE,
			createdAt INTEGER NOT NULL
		);
	`).run();
    exports.db.prepare(`
		CREATE TABLE IF NOT EXISTS tags (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE,
			thumbnailImageId INTEGER
		);
	`).run();
    exports.db.prepare(`
		CREATE TABLE IF NOT EXISTS image_tags (
			imageId INTEGER NOT NULL,
			tagId INTEGER NOT NULL,
			PRIMARY KEY (imageId, tagId)
		);
	`).run();
    // helpful indexes
    exports.db.prepare('CREATE INDEX IF NOT EXISTS idx_images_createdAt ON images (createdAt DESC)').run();
    exports.db.prepare('CREATE INDEX IF NOT EXISTS idx_image_tags_tagId ON image_tags (tagId)').run();
    exports.db.prepare('CREATE INDEX IF NOT EXISTS idx_image_tags_imageId ON image_tags (imageId)').run();
    // ------ MIGRATION: add tags.group_name if missing ------
    const cols = exports.db.prepare(`PRAGMA table_info('tags');`).all();
    const hasGroupName = cols.some(c => c.name === 'group_name');
    if (!hasGroupName) {
        exports.db.prepare(`ALTER TABLE tags ADD COLUMN group_name TEXT;`).run();
    }
}
