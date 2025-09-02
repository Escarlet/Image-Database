import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { fileURLToPath } from 'url';
import { db, ensureSchema } from './lib/db';
import { createHash } from 'crypto';
import sharp from 'sharp';

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 4001;

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

const dataDir = path.join(process.cwd(), 'data');
const uploadsDir = path.join(dataDir, 'uploads');
const thumbsDir = path.join(dataDir, 'thumbs');
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(thumbsDir, { recursive: true });

ensureSchema();

const storage = multer.diskStorage({
	destination: function (_req, _file, cb) {
		cb(null, uploadsDir);
	},
	filename: function (_req, file, cb) {
		const timestamp = Date.now();
		const safe = file.originalname.replace(/[^a-zA-Z0-9_.-]+/g, '_');
		cb(null, `${timestamp}_${safe}`);
	}
});

const upload = multer({ storage });

app.use('/images', express.static(uploadsDir));
app.use('/thumbs', express.static(thumbsDir));

function sha256File(filePath: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const hash = createHash('sha256');
		const stream = fs.createReadStream(filePath);
		stream.on('data', (data) => hash.update(data));
		stream.on('end', () => resolve(hash.digest('hex')));
		stream.on('error', reject);
	});
}

async function generateThumbnail(srcPath: string, destPath: string) {
	await sharp(srcPath).resize(320, 320, { fit: 'inside' }).toFile(destPath);
}

app.get('/api/tags', (req, res) => {
	const rows = db
		.prepare(
			`SELECT t.id, t.name,
				(SELECT COUNT(*) FROM image_tags it WHERE it.tagId = t.id) as count,
				t.thumbnailImageId
			 FROM tags t ORDER BY t.name COLLATE NOCASE ASC`
		)
		.all();
	res.json(rows);
});

app.post('/api/tags', (req, res) => {
	const { name } = req.body as { name: string };
	if (!name || typeof name !== 'string') return res.status(400).json({ error: 'Invalid name' });
	try {
		const info = db.prepare('INSERT INTO tags (name) VALUES (?)').run(name.trim());
		res.json({ id: info.lastInsertRowid, name: name.trim() });
	} catch (e: any) {
		if (e && e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
			return res.status(409).json({ error: 'Tag already exists' });
		}
		throw e;
	}
});

app.patch('/api/tags/:id', (req, res) => {
	const id = Number(req.params.id);
	const { name, thumbnailImageId, group, group_name } = req.body as {
	  name?: string; thumbnailImageId?: number | null; group?: string | null; group_name?: string | null;
	};
  
	const tag = db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
	if (!tag) return res.status(404).json({ error: 'Not found' });
  
	// Use a transaction in case multiple fields are updated
	const tx = db.transaction(() => {
	  if (name !== undefined) {
		try {
		  db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(name.trim(), id);
		} catch (e: any) {
		  if (e && e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
			throw { status: 409, body: { error: 'Tag name already exists' } };
		  }
		  throw e;
		}
	  }
	  if (thumbnailImageId !== undefined) {
		db.prepare('UPDATE tags SET thumbnailImageId = ? WHERE id = ?').run(thumbnailImageId, id);
	  }
	  if (group !== undefined || group_name !== undefined) {
		const newGroup = (group_name !== undefined ? group_name : group) ?? null;
		db.prepare('UPDATE tags SET group_name = ? WHERE id = ?').run(newGroup, id);
	  }
	});
  
	try {
	  tx();
	} catch (e: any) {
	  if (e.status) return res.status(e.status).json(e.body);
	  throw e;
	}
  
	res.json({ ok: true });
  });

app.post('/api/tag-groups/rename', (req, res) => {
	const { oldName, newName } = req.body as { oldName?: string | null; newName?: string | null };
	db.prepare(`
	  UPDATE tags
	  SET group_name = ?
	  WHERE COALESCE(group_name, '') = COALESCE(?, '')
	`).run(newName ?? null, oldName ?? '');
	res.json({ ok: true });
  });
	

app.delete('/api/tags/:id', (req, res) => {
	const id = Number(req.params.id);
	db.prepare('DELETE FROM image_tags WHERE tagId = ?').run(id);
	db.prepare('DELETE FROM tags WHERE id = ?').run(id);
	res.json({ ok: true });
});

app.get('/api/images', (req, res) => {
	const tags = (req.query.tags as string | undefined)?.split(',').filter(Boolean) || [];
	const q = (req.query.q as string | undefined)?.trim();
	const untagged = req.query.untagged === '1' || req.query.untagged === 'true';
	if (untagged) {
		const rows = db
			.prepare(
				`SELECT i.* FROM images i
				 LEFT JOIN image_tags it ON it.imageId = i.id
				 WHERE it.imageId IS NULL
				 ORDER BY i.createdAt DESC`
			)
			.all();
		return res.json(rows);
	}
	if (tags.length === 0 && !q) {
		const rows = db
			.prepare(
				`SELECT i.* FROM images i ORDER BY i.createdAt DESC`
			)
			.all();
		return res.json(rows);
	}
	if (tags.length > 0) {
		// match images having all selected tags
		const placeholders = tags.map(() => '?').join(',');
		const rows = db
			.prepare(
				`SELECT i.* FROM images i
				 JOIN image_tags it ON it.imageId = i.id
				 JOIN tags t ON t.id = it.tagId
				 WHERE t.name IN (${placeholders})
				 GROUP BY i.id
				 HAVING COUNT(DISTINCT t.id) = ${tags.length}
				 ORDER BY i.createdAt DESC`
			)
			.all(tags);
		return res.json(rows);
	}
	// free text not strictly needed but allow filename match
	const rows = db
		.prepare(`SELECT i.* FROM images i WHERE i.originalName LIKE ? ORDER BY i.createdAt DESC`)
		.all(`%${q}%`);
	return res.json(rows);
});

app.get('/api/images/:id', (req, res) => {
	const id = Number(req.params.id);
	const image = db.prepare('SELECT * FROM images WHERE id = ?').get(id);
	if (!image) return res.status(404).json({ error: 'Not found' });
	const tags = db
		.prepare('SELECT t.* FROM tags t JOIN image_tags it ON it.tagId = t.id WHERE it.imageId = ? ORDER BY t.name COLLATE NOCASE ASC')
		.all(id);
	res.json({ ...image, tags });
});

app.post('/api/images/upload', upload.array('files', 20), async (req, res) => {
	const files = (req as any).files as Express.Multer.File[];
	const tags = (req.body.tags ? String(req.body.tags) : '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	const created: any[] = [];
	for (const f of files) {
		const hash = await sha256File(f.path);
		const existing = db.prepare('SELECT * FROM images WHERE hash = ?').get(hash);
		if (existing) {
			// delete uploaded duplicate file
			try { fs.unlinkSync(f.path); } catch {}
			continue;
		}
		const thumbPath = path.join(thumbsDir, `${path.parse(f.filename).name}.jpg`);
		await generateThumbnail(f.path, thumbPath);
		const info = db
			.prepare('INSERT INTO images (filename, originalName, hash, createdAt) VALUES (?, ?, ?, ?)')
			.run(f.filename, f.originalname, hash, Date.now());
		const imageId = Number(info.lastInsertRowid);
		for (const t of tags) {
			let tagRow = db.prepare('SELECT * FROM tags WHERE name = ?').get(t) as { id: number; name: string } | undefined;
			if (!tagRow) {
				const tinfo = db.prepare('INSERT INTO tags (name) VALUES (?)').run(t);
				tagRow = { id: Number(tinfo.lastInsertRowid), name: t } as any;
			}
			const tagId = (tagRow as { id: number }).id;
			try {
				db.prepare('INSERT OR IGNORE INTO image_tags (imageId, tagId) VALUES (?, ?)').run(imageId, tagId);
			} catch {}
		}
		created.push({ id: imageId });
	}
	res.json({ created });
});

app.post('/api/images/:id/tags', (req, res) => {
	const id = Number(req.params.id);
	const { tags } = req.body as { tags: string[] };
	if (!Array.isArray(tags)) return res.status(400).json({ error: 'tags must be array' });
	for (const t of tags) {
		let tagRow = db.prepare('SELECT * FROM tags WHERE name = ?').get(t) as { id: number; name: string } | undefined;
		if (!tagRow) {
			const info = db.prepare('INSERT INTO tags (name) VALUES (?)').run(t);
			tagRow = { id: Number(info.lastInsertRowid), name: t } as any;
		}
		const tagId = (tagRow as { id: number }).id;
		db.prepare('INSERT OR IGNORE INTO image_tags (imageId, tagId) VALUES (?, ?)').run(id, tagId);
	}
	res.json({ ok: true });
});

app.patch('/api/images/:id', (req, res) => {
	const id = Number(req.params.id);
	const { originalName } = req.body as { originalName?: string };
	if (originalName !== undefined) {
		db.prepare('UPDATE images SET originalName = ? WHERE id = ?').run(originalName, id);
	}
	res.json({ ok: true });
});

app.delete('/api/images/:id', (req, res) => {
	const id = Number(req.params.id);
	const image = db.prepare('SELECT * FROM images WHERE id = ?').get(id) as { id: number; filename: string } | undefined;
	if (!image) return res.status(404).json({ error: 'Not found' });
	db.prepare('DELETE FROM image_tags WHERE imageId = ?').run(id);
	db.prepare('UPDATE tags SET thumbnailImageId = NULL WHERE thumbnailImageId = ?').run(id);
	try { fs.unlinkSync(path.join(uploadsDir, image.filename)); } catch {}
	try { fs.unlinkSync(path.join(thumbsDir, `${path.parse(image.filename).name}.jpg`)); } catch {}
	db.prepare('DELETE FROM images WHERE id = ?').run(id);
	res.json({ ok: true });
});

app.delete('/api/images/:id/tags/:tagId', (req, res) => {
	const imageId = Number(req.params.id);
	const tagId = Number(req.params.tagId);
	db.prepare('DELETE FROM image_tags WHERE imageId = ? AND tagId = ?').run(imageId, tagId);
	res.json({ ok: true });
  });
  

app.get('/api/tags/:id/images', (req, res) => {
	const id = Number(req.params.id);
	const rows = db
		.prepare(
			`SELECT i.* FROM images i JOIN image_tags it ON it.imageId = i.id WHERE it.tagId = ? ORDER BY i.createdAt DESC`
		)
		.all(id);
	res.json(rows);
});

app.get('/api/tags-with-thumbs', (req, res) => {
	const rows = db
	  .prepare(
		`SELECT t.id, t.name, t.thumbnailImageId, t.group_name AS "group",
		  CASE WHEN t.thumbnailImageId IS NOT NULL THEN (SELECT filename FROM images WHERE id = t.thumbnailImageId)
		  ELSE (
			SELECT i.filename FROM images i
			JOIN image_tags it ON it.imageId = i.id
			WHERE it.tagId = t.id
			ORDER BY i.createdAt DESC LIMIT 1
		  )
		  END AS thumbFilename,
		  (SELECT COUNT(*) FROM image_tags it WHERE it.tagId = t.id) as count
		 FROM tags t ORDER BY t.name COLLATE NOCASE ASC`
	  )
	  .all();
  
	const mapped = rows.map((r: any) => ({
	  id: r.id,
	  name: r.name,
	  count: r.count,
	  group: r.group ?? null, // <-- expose to client
	  thumbnailUrl: r.thumbFilename ? `/thumbs/${path.parse(r.thumbFilename).name}.jpg` : null
	}));
	res.json(mapped);
  });
  

app.get('/api/untagged-summary', (req, res) => {
	const row = db.prepare(
		`SELECT COUNT(*) as count FROM images i LEFT JOIN image_tags it ON it.imageId = i.id WHERE it.imageId IS NULL`
	).get() as { count: number };
	const latest = db.prepare(
		`SELECT i.filename FROM images i LEFT JOIN image_tags it ON it.imageId = i.id WHERE it.imageId IS NULL ORDER BY i.createdAt DESC LIMIT 1`
	).get() as { filename?: string } | undefined;
	const thumbFilename = latest?.filename ? `/thumbs/${path.parse(latest.filename).name}.jpg` : null;
	res.json({ count: row.count, thumbnailUrl: thumbFilename });
});

app.listen(PORT, () => {
	console.log(`Server listening on http://localhost:${PORT}`);
});


