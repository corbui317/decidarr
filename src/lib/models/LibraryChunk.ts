import mongoose, { Model, Types } from 'mongoose';
import { libraryItemSchema, type ILibraryItem } from './LibraryCache';

/**
 * One slice of a stored library's items or of a user's visible keys. Every chunk of one write
 * shares a generation, which a `librarycaches` or `libraryvisibilities` header names once the
 * whole write is stored, and expires with the header that write produced.
 */
export interface ILibraryChunk {
  generation: Types.ObjectId;
  index: number;
  items?: ILibraryItem[];
  plexIds?: string[];
  expiresAt: Date;
}

const libraryChunkSchema = new mongoose.Schema<ILibraryChunk>({
  generation: { type: mongoose.Schema.Types.ObjectId, required: true },
  index: { type: Number, required: true },
  items: { type: [libraryItemSchema], default: undefined },
  plexIds: { type: [String], default: undefined },
  expiresAt: { type: Date, required: true },
});

libraryChunkSchema.index({ generation: 1, index: 1 }, { unique: true });
libraryChunkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const LibraryChunk: Model<ILibraryChunk> =
  mongoose.models.LibraryChunk || mongoose.model<ILibraryChunk>('LibraryChunk', libraryChunkSchema);
