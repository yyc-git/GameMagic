import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { List } from 'immutable';
import type { ForumTag } from '../types';
import * as ForumService from '../api/forumService';

export interface ForumState {
    tags: List<ForumTag>;
    tagsLoading: boolean;
    tagsError: string | null;
}

const initialState: ForumState = {
    tags: List(),
    tagsLoading: true,
    tagsError: null,
};

/**
 * Fetch all tags from the server, including up-to-date post counts.
 * Called on app mount to populate the tag sidebar and editor tag selector.
 */
export const fetchTags = createAsyncThunk(
    'forum/fetchTags',
    async () => {
        const loaded = await ForumService.getAllTags();
        return loaded;
    }
);

const forumSlice = createSlice({
    name: 'forum',
    initialState,
    reducers: {
        setTags(state, action) {
            // Return new state to avoid Immer proxying Immutable List
            return {
                ...state,
                tags: List(action.payload),
                tagsLoading: false,
            };
        },
        setTagsLoading(state, action) {
            return {
                ...state,
                tagsLoading: action.payload,
            };
        },
        setTagsError(state, action) {
            return {
                ...state,
                tagsError: action.payload,
            };
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(fetchTags.pending, (state) => {
                return {
                    ...state,
                    tagsLoading: true,
                    tagsError: null,
                };
            })
            .addCase(fetchTags.fulfilled, (state, action) => {
                // Return new state to avoid Immer proxying Immutable List
                return {
                    ...state,
                    tags: List(action.payload),
                    tagsLoading: false,
                    tagsError: null,
                };
            })
            .addCase(fetchTags.rejected, (state, action) => {
                return {
                    ...state,
                    tagsLoading: false,
                    tagsError: action.error.message || 'Failed to load tags',
                };
            });
    },
});

export const { setTags, setTagsLoading, setTagsError } = forumSlice.actions;
export default forumSlice.reducer;
