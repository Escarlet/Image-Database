import { create } from 'zustand';

type State = {
	selectedTags: string[];
	setSelectedTags: (tags: string[]) => void;
	addTag: (tag: string) => void;
	removeTag: (tag: string) => void;
};

export const useAppStore = create<State>((set) => ({
	selectedTags: [],
	setSelectedTags: (tags) => set({ selectedTags: Array.from(new Set(tags)) }),
	addTag: (tag) => set((s) => ({ selectedTags: Array.from(new Set([...s.selectedTags, tag])) })),
	removeTag: (tag) => set((s) => ({ selectedTags: s.selectedTags.filter((t) => t !== tag) })),
}));


