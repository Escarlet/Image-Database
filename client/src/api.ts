import axios from 'axios';

export const api = axios.create({
	baseURL: 'http://localhost:4001',
});

export type TagWithThumb = { id: number; name: string; count: number; thumbnailUrl: string | null; group?: string | null; };
export type ImageItem = { id: number; filename: string; originalName: string; createdAt: number };
export type ImageDetail = ImageItem & { tags: { id: number; name: string; group?: string | null }[] };

export async function fetchTags(): Promise<TagWithThumb[]> {
	const { data } = await api.get('/api/tags-with-thumbs');
	const base = api.defaults.baseURL?.replace(/\/$/, '') ?? '';
	return (data as any[]).map(t => ({
		...t,
		thumbnailUrl: t.thumbnailUrl ? `${base}${t.thumbnailUrl}` : null,
	}));
}

export async function fetchImagesByTags(tags: string[]): Promise<ImageItem[]> {
	const params = tags.length ? { tags: tags.join(',') } : {};
	const { data } = await api.get('/api/images', { params });
	return data;
}

export async function fetchUntaggedImages(): Promise<ImageItem[]> {
	const { data } = await api.get('/api/images', { params: { untagged: 1 } });
	return data;
}

export async function fetchUntaggedSummary(): Promise<{ count: number; thumbnailUrl: string | null }>{
	const { data } = await api.get('/api/untagged-summary');
	const base = api.defaults.baseURL?.replace(/\/$/, '') ?? '';
	return { count: data.count, thumbnailUrl: data.thumbnailUrl ? `${base}${data.thumbnailUrl}` : null };
}

export async function uploadImages(
	files: File[],
	tags: string[],
	defaultGroup?: string,
	overrideGroups?: boolean
): Promise<void> {
	const form = new FormData();
	for (const f of files) form.append('files', f);
	if (tags.length) form.append('tags', tags.join(','));
	if (defaultGroup !== undefined) form.append('defaultGroup', defaultGroup);
	if (overrideGroups !== undefined) form.append('overrideGroups', overrideGroups ? '1' : '0');
	await api.post('/api/images/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
}

export function imageUrl(filename: string) {
	const base = api.defaults.baseURL?.replace(/\/$/, '') ?? '';
	return `${base}/images/${filename}`;
}

export function thumbUrlFromFilename(filename: string) {
	const baseName = filename.replace(/\.[^.]+$/, '');
	const base = api.defaults.baseURL?.replace(/\/$/, '') ?? '';
	return `${base}/thumbs/${baseName}.jpg`;
}

export async function fetchImageDetail(id: number): Promise<ImageDetail> {
	const { data } = await api.get(`/api/images/${id}`);
	return data;
}

export async function setTagThumbnail(tagId: number, imageId: number): Promise<void> {
	await api.patch(`/api/tags/${tagId}`, { thumbnailImageId: imageId });
}

export async function addTagsToImage(imageId: number, tags: string[]): Promise<void> {
	await api.post(`/api/images/${imageId}/tags`, { tags });
}

export async function renameImage(imageId: number, originalName: string): Promise<void> {
	await api.patch(`/api/images/${imageId}`, { originalName });
}

export async function deleteImage(imageId: number): Promise<void> {
	await api.delete(`/api/images/${imageId}`);
}

// api.ts (append these)

export async function removeTagFromImage(imageId: number, tagId: number): Promise<void> {
	await api.delete(`/api/images/${imageId}/tags/${tagId}`);
  }
  
  export async function renameTag(tagId: number, name: string): Promise<void> {
	await api.patch(`/api/tags/${tagId}`, { name });
  }
  
  /**
   * Replace one tag with another on a single image (non-global).
   * If the new tag name doesn't exist yet, your backend should create it.
   */
  export async function replaceTagOnImage(imageId: number, oldTagId: number, newName: string): Promise<void> {
	await addTagsToImage(imageId, [newName]);
	await removeTagFromImage(imageId, oldTagId);
  }

  export async function setTagGroup(tagId: number, group: string | null): Promise<void> {
	await api.patch(`/api/tags/${tagId}`, { group });
  }
  
  /**
   * Rename a group globally (affects all tags currently in that group).
   * Backend should update all rows where group = oldName → newName.
   */
  export async function renameTagGroup(oldName: string, newName: string): Promise<void> {
	await api.post(`/api/tag-groups/rename`, { oldName, newName });
  }