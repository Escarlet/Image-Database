import { useMemo, useRef, useState, useEffect } from 'react'
import './App.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addTagsToImage,
  deleteImage,
  fetchImageDetail,
  fetchImagesByTags,
  fetchTags,
  fetchUntaggedImages,
  fetchUntaggedSummary,
  imageUrl,
  renameImage,
  setTagThumbnail,
  thumbUrlFromFilename,
  uploadImages,              // <-- supports (files, tags, defaultGroup?, overrideGroups?)
  removeTagFromImage,
  renameTag,
  replaceTagOnImage,
  setTagGroup,
  renameTagGroup
} from './api'
import { useAppStore } from './store'
import ModalPortal from './ModalPortal'

function App() {
  const qc = useQueryClient();
  const { selectedTags, addTag, removeTag, setSelectedTags } = useAppStore()
  const [search, setSearch] = useState('')
  const uploadRef = useRef<HTMLInputElement | null>(null)
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [uploadTags, setUploadTags] = useState('')
  const [uploadDefaultGroup, setUploadDefaultGroup] = useState('')        // NEW
  const [overrideGroups, setOverrideGroups] = useState(false)             // NEW
  const [showUploadModal, setShowUploadModal] = useState(false)

  const tagsQuery = useQuery({ queryKey: ['tags'], queryFn: fetchTags })
  const untaggedSummary = useQuery({ queryKey: ['untagged-summary'], queryFn: fetchUntaggedSummary })
  const imagesQuery = useQuery({
    queryKey: ['images', selectedTags.sort().join(',')],
    queryFn: () => fetchImagesByTags(selectedTags),
    enabled: selectedTags.length > 0
  })
  const untaggedImagesQuery = useQuery({
    queryKey: ['images-untagged'],
    queryFn: fetchUntaggedImages,
    enabled: selectedTags.length === 0
  })

  // per-tag group inline editor state
  const [groupEdits, setGroupEdits] = useState<Record<number, string>>({});
  const [savingTagId, setSavingTagId] = useState<number | null>(null);
  const setEdit = (id: number, val: string) =>
    setGroupEdits(prev => ({ ...prev, [id]: val }));

  // group filter chips
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const toggleGroup = (g: string) =>
    setSelectedGroups(prev => prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g]);
  const clearGroups = () => setSelectedGroups([]);

  const groupMeta = useMemo(() => {
    const list = tagsQuery.data ?? [];
    const map = new Map<string, { name: string; tags: number; images: number }>();
    for (const t of list) {
      const g = (t.group && t.group.trim()) ? t.group.trim() : 'Ungrouped';
      const cur = map.get(g) ?? { name: g, tags: 0, images: 0 };
      cur.tags += 1;
      cur.images += t.count ?? 0;
      map.set(g, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tagsQuery.data]);

  const tagsForGallery = useMemo(() => {
    const list = tagsQuery.data ?? [];
    const q = search.trim().toLowerCase();
    const groups = new Set(selectedGroups);
    return list.filter(t => {
      const nameOk = q ? t.name.toLowerCase().includes(q) : true;
      const gname = (t.group && t.group.trim()) ? t.group.trim() : 'Ungrouped';
      const groupOk = groups.size ? groups.has(gname) : true;
      return nameOk && groupOk;
    });
  }, [tagsQuery.data, search, selectedGroups]);

  const filteredTags = useMemo(() => {
    return tagsForGallery.filter(t => !selectedTags.includes(t.name));
  }, [tagsForGallery, selectedTags]);

  const showUntaggedCard = !search.trim() && selectedGroups.length === 0;

  // group header inline edit
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : []
    if (files.length === 0) return
    setUploadFiles(files)
    setUploadTags(selectedTags.join(', '))
    setUploadDefaultGroup('')      // reset
    setOverrideGroups(false)       // reset
    setShowUploadModal(true)
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>Image Database</h1>
        <div className="actions">
          <input type="text" placeholder="Search tags..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="selected-tags">
            {selectedTags.map(t => (
              <span key={t} className="chip" onClick={() => removeTag(t)}>{t} ✕</span>
            ))}
            {selectedTags.length > 0 && (
              <button className="clear" onClick={() => setSelectedTags([])}>Clear</button>
            )}
          </div>
          <button className="upload" onClick={() => uploadRef.current?.click()}>Upload Images</button>
          <input ref={uploadRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={onUpload} />
        </div>
      </header>

      <main>
        {(tagsQuery.isLoading || imagesQuery.isLoading) && <div className="loading">Loading...</div>}
        {selectedTags.length === 0 && tagsQuery.data && (
          <>
            <section className="group-tags-section">
              <h2 className="section-title">Group Tags</h2>
              <div className="group-filter">
                {groupMeta.map(g => (
                  <button
                    key={g.name}
                    className={`chip ${selectedGroups.includes(g.name) ? 'active' : ''}`}
                    onClick={() => toggleGroup(g.name)}
                    title={`${g.tags} tags • ${g.images} images`}
                  >
                    {g.name}
                    <span className="count">{g.tags}</span>
                  </button>
                ))}
                {selectedGroups.length > 0 && (
                  <button className="clear" onClick={clearGroups}>Clear groups</button>
                )}
              </div>
            </section>

            <section className="tags-section">
              <h2 className="section-title">Tags</h2>
            </section>

            <div className="tag-list">
              <div className="filtered-tags">
                {filteredTags.map(t => (
                  <span key={t.id} className="chip" onClick={() => addTag(t.name)}>{t.name}</span>
                ))}
              </div>
            </div>

            <div className="tag-gallery">
              {showUntaggedCard && (
                <button className="tag-card" onClick={() => setSelectedTags(['__UNTAGGED__'])}>
                  {untaggedSummary.data?.thumbnailUrl ? <img src={untaggedSummary.data.thumbnailUrl} alt="Untagged" /> : <div className="tag-thumb-placeholder" />}
                  <div className="tag-card-info">
                    <span>Untagged</span>
                    <span className="count">{untaggedSummary.data?.count ?? 0}</span>
                  </div>
                </button>
              )}

              {(() => {
                const all = [...tagsForGallery].sort((a, b) => {
                  const ga = (a.group ?? '').localeCompare(b.group ?? '');
                  if (ga !== 0) return ga;
                  return a.name.localeCompare(b.name);
                });

                const grouped = all.reduce((acc, tag) => {
                  const key = (tag.group && tag.group.trim()) ? tag.group.trim() : 'Ungrouped';
                  (acc[key] ||= []).push(tag);
                  return acc;
                }, {} as Record<string, typeof tagsQuery.data>);

                const entries = Object.entries(grouped);
                if (!entries.length) return <div className="loading">No tags match.</div>;

                return entries.map(([groupName, tags]) => (
                  <div key={groupName} className="tag-group">
                    {/* group header / rename UI */}
                    <div className="tag-group-title-row">
                      {editingGroupKey === groupName ? (
                        <>
                          <input
                            className="group-inline-input"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            placeholder={groupName}
                          />
                          <button
                            className="group-action save"
                            onClick={async () => {
                              const newName = editingGroupName.trim();
                              if (!newName || newName === groupName) {
                                setEditingGroupKey(null);
                                setEditingGroupName('');
                                return;
                              }
                              await renameTagGroup(groupName === 'Ungrouped' ? '' : groupName, newName);
                              setEditingGroupKey(null);
                              setEditingGroupName('');
                              await qc.invalidateQueries({ queryKey: ['tags'] });
                            }}
                          >Save</button>
                          <button className="group-action" onClick={() => { setEditingGroupKey(null); setEditingGroupName(''); }}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <h3 className="tag-group-title">{groupName}</h3>
                          <div className="tag-group-actions">
                            <button
                              className="group-action"
                              title="Rename group"
                              onClick={() => { setEditingGroupKey(groupName); setEditingGroupName(groupName === 'Ungrouped' ? '' : groupName); }}
                            >✎</button>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="tag-group-content">
                      {tags.map(t => (
                        <div key={t.id} className="tag-card">
                          <button className="tag-card-click" onClick={() => addTag(t.name)}>
                            {t.thumbnailUrl ? <img src={t.thumbnailUrl} alt={t.name} /> : <div className="tag-thumb-placeholder" />}
                            <div className="tag-card-info">
                              <span>{t.name}</span>
                              <span className="count">{t.count}</span>
                            </div>
                          </button>

                          {/* per-tag group editor */}
                          <div
                            className="tag-group-editor"
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            <input
                              className="tag-inline-input"
                              value={groupEdits[t.id] ?? (t.group ?? '')}
                              placeholder="Set group (empty = Ungrouped)"
                              onChange={(e) => setEdit(t.id, e.currentTarget.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const raw = (groupEdits[t.id] ?? (t.group ?? '')).trim();
                                  const toSet = raw ? raw : null;
                                  if ((t.group ?? '') !== (toSet ?? '')) {
                                    try {
                                      setSavingTagId(t.id);
                                      await setTagGroup(t.id, toSet);
                                      await qc.invalidateQueries({ queryKey: ['tags'] });
                                    } finally {
                                      setSavingTagId(null);
                                    }
                                  }
                                }
                              }}
                            />
                            <button
                              className="tag-action save"
                              disabled={savingTagId === t.id}
                              onClick={async () => {
                                const raw = (groupEdits[t.id] ?? (t.group ?? '')).trim();
                                const toSet = raw ? raw : null;
                                if ((t.group ?? '') === (toSet ?? '')) return;
                                try {
                                  setSavingTagId(t.id);
                                  await setTagGroup(t.id, toSet);
                                  await qc.invalidateQueries({ queryKey: ['tags'] });
                                } finally {
                                  setSavingTagId(null);
                                }
                              }}
                            >
                              {savingTagId === t.id ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ));
              })()}
            </div>
          </>
        )}

        {selectedTags.length > 0 && selectedTags[0] !== '__UNTAGGED__' && imagesQuery.data && (
          <div className="grid">
            {imagesQuery.data.map(img => (
              <ImageCard key={img.id} id={img.id} filename={img.filename} originalName={img.originalName} selectedTags={selectedTags} />
            ))}
          </div>
        )}
        {selectedTags.length > 0 && selectedTags[0] !== '__UNTAGGED__' && imagesQuery.data && imagesQuery.data.length === 0 && (
          <div className="loading">No images match the selected tags.</div>
        )}
        {selectedTags.length > 0 && selectedTags[0] === '__UNTAGGED__' && untaggedImagesQuery.data && (
          <div className="grid">
            {untaggedImagesQuery.data.map(img => (
              <ImageCard key={img.id} id={img.id} filename={img.filename} originalName={img.originalName} selectedTags={selectedTags} />
            ))}
          </div>
        )}
      </main>

      {showUploadModal && (
        <div className="modal" onClick={() => { setShowUploadModal(false); setUploadFiles([]) }}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => { setShowUploadModal(false); setUploadFiles([]) }}>✕</button>
            <h3>Upload Images</h3>
            <div className="upload-preview">
              <div className="upload-count">{uploadFiles.length} file(s) selected</div>
              <div className="upload-thumbnails">
                {uploadFiles.map((file, i) => (
                  <div key={i} className="upload-thumb">
                    <img src={URL.createObjectURL(file)} alt={file.name} />
                    <span className="upload-filename">{file.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="add-tags" style={{ flexDirection: 'column', gap: 8 }}>
              <input
                value={uploadTags}
                onChange={(e) => setUploadTags(e.target.value)}
                placeholder={`Tags (comma separated). Use "tag|group" or "tag/group" for per-tag group`}
              />
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <input
                  value={uploadDefaultGroup}
                  onChange={(e) => setUploadDefaultGroup(e.target.value)}
                  placeholder="Default group for these tags (optional)"
                  style={{ flex: 1 }}
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={overrideGroups}
                    onChange={(e) => setOverrideGroups(e.target.checked)}
                  />
                  Override existing groups
                </label>
              </div>

              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <button onClick={async () => {
                  const tags = uploadTags.split(',').map(s => s.trim()).filter(Boolean);
                  await uploadImages(
                    uploadFiles,
                    tags,
                    uploadDefaultGroup.trim() || undefined,
                    overrideGroups
                  );
                  setShowUploadModal(false);
                  setUploadFiles([]);
                  setUploadTags('');
                  setUploadDefaultGroup('');
                  setOverrideGroups(false);
                  if (uploadRef.current) uploadRef.current.value = '';
                  if (tags.length === 0) {
                    setSelectedTags(['__UNTAGGED__'])
                  }
                  await Promise.all([tagsQuery.refetch(), imagesQuery.refetch()])
                }}>Upload</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ImageCard({ id, filename, originalName, selectedTags }: { id: number; filename: string; originalName: string; selectedTags: string[] }) {
  const [open, setOpen] = useState(false);
  const detail = useQuery({ queryKey: ['image', id], queryFn: () => fetchImageDetail(id) });
  const hasSelection = selectedTags.length > 0;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  return (
    <div className={`image-card ${open ? 'modal-open' : ''}`} onClick={() => setOpen(true)}>
      <div>
        <div className="tag">
          {detail.data?.tags.map((t: any) => (
            <span key={t.id ?? t.name} className={`tag ${selectedTags.includes(t.name) ? 'highlight' : hasSelection ? 'tag-empty' : ''}`}>
              {t.name}
            </span>
          )) || 'No tags'}
        </div>
      </div>
      <img src={thumbUrlFromFilename(filename)} alt={originalName} loading="lazy" />

      {open && (
        <ModalPortal>
          <ImageModal id={id} filename={filename} originalName={originalName} onClose={() => setOpen(false)} />
        </ModalPortal>
      )}
    </div>
  );
}

function ImageModal({ id, filename, originalName, onClose }: { id: number; filename: string; originalName: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['image', id], queryFn: () => fetchImageDetail(id) });
  const [newTags, setNewTags] = useState('');
  const [newName, setNewName] = useState(originalName);
  const tagsQuery = useQuery({ queryKey: ['tags'], queryFn: fetchTags });

  const [editingTagId, setEditingTagId] = useState<number | null>(null);
  const [editingTagName, setEditingTagName] = useState('');
  const [replacingTagId, setReplacingTagId] = useState<number | null>(null);
  const [replacingWith, setReplacingWith] = useState('');

  const qc = useQueryClient();
  const { selectedTags, setSelectedTags } = useAppStore();

  async function refetchAll() {
    await Promise.all([
      detail.refetch(),
      tagsQuery.refetch(),
      qc.invalidateQueries({ queryKey: ['images'] }),
      qc.invalidateQueries({ queryKey: ['tags'] }),
    ]);
  }

  async function handleGlobalRename(tagId: number, oldName: string) {
    const nextName = editingTagName.trim();
    if (!nextName || nextName === oldName) {
      setEditingTagId(null); setEditingTagName('');
      return;
    }
    await renameTag(tagId, nextName);

    if (selectedTags.includes(oldName)) {
      setSelectedTags(selectedTags.map(t => (t === oldName ? nextName : t)));
    }

    setEditingTagId(null); setEditingTagName('');
    await refetchAll();
  }

  async function handleRemoveFromImage(tagId: number) {
    await removeTagFromImage(id, tagId);
    await refetchAll();
  }

  async function handleReplaceOnImage(tagId: number) {
    const name = replacingWith.trim();
    if (!name) return;
    await replaceTagOnImage(id, tagId, name);
    setReplacingTagId(null); setReplacingWith('');
    await refetchAll();
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>✕</button>

        <div className="modal-toolbar">
          <div className="add-tags">
            <input value={newTags} onChange={(e) => setNewTags(e.target.value)} placeholder="Add tags (comma separated)" />
            <button onClick={async () => {
              const tags = newTags.split(',').map(s => s.trim()).filter(Boolean);
              if (!tags.length) return;
              await addTagsToImage(id, tags);
              setNewTags('');
              await Promise.all([detail.refetch(), tagsQuery.refetch(), qc.invalidateQueries({ queryKey: ['images'] })]);
            }}>Add</button>
          </div>

          <div className="add-tags rename-row">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Rename image" />
            <button onClick={async () => { await renameImage(id, newName); await detail.refetch(); }}>Rename</button>
            <button className="danger" onClick={async () => { await deleteImage(id); onClose(); window.location.reload(); }}>Delete</button>
          </div>
        </div>

        <div className="modal-body">
          <img src={imageUrl(filename)} alt={originalName} />

          {detail.data && (
            <div className="tag-list">
              <h3>Tags</h3>
              <div className="tag-row">
                {detail.data.tags.map((t) => (
                  <div key={t.id} className="chip tag-chip">
                    {editingTagId === t.id ? (
                      <>
                        <input
                          className="tag-inline-input"
                          value={editingTagName}
                          onChange={(e) => setEditingTagName(e.target.value)}
                          placeholder={t.name}
                        />
                        <button className="tag-action save" onClick={() => handleGlobalRename(t.id, t.name)}>Save</button>
                        <button className="tag-action" onClick={() => { setEditingTagId(null); setEditingTagName(''); }}>Cancel</button>
                      </>
                    ) : replacingTagId === t.id ? (
                      <>
                        <input
                          className="tag-inline-input"
                          value={replacingWith}
                          onChange={(e) => setReplacingWith(e.target.value)}
                          placeholder="New tag (this image only)"
                        />
                        <button className="tag-action save" onClick={() => handleReplaceOnImage(t.id)}>Apply</button>
                        <button className="tag-action" onClick={() => { setReplacingTagId(null); setReplacingWith(''); }}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <span className="tag-name">{t.name}</span>
                        <div className="tag-actions">
                          <button className="tag-action" title="Rename globally" onClick={() => { setEditingTagId(t.id); setEditingTagName(t.name); }}>✎</button>
                          <button className="tag-action" title="Remove from this image" onClick={() => handleRemoveFromImage(t.id)}>×</button>
                          <button className="tag-action" title="Replace on this image only" onClick={() => { setReplacingTagId(t.id); setReplacingWith(''); }}>⇄</button>
                          <button className="tag-action" title="Set as tag thumbnail" onClick={async () => { await setTagThumbnail(t.id, id); await tagsQuery.refetch(); }}>★</button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App
