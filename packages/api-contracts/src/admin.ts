import { z } from 'zod';

export const adminUserApprovalBodySchema = z.object({ approved: z.boolean() });
export type AdminUserApprovalBody = z.infer<typeof adminUserApprovalBodySchema>;

export const adminUserApprovalParamsSchema = z.object({ plexUserId: z.string() });
export type AdminUserApprovalParams = z.infer<typeof adminUserApprovalParamsSchema>;

export const plexFriendUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  thumb: z.string().optional(),
  isApproved: z.boolean(),
});
export type PlexFriendUser = z.infer<typeof plexFriendUserSchema>;

export const adminUsersListResponseSchema = z.object({
  users: z.array(plexFriendUserSchema),
  /** Present when the Friends could not be loaded from Plex, so `users` holds only people Decidarr knows. */
  friendsProblem: z.enum(['unreachable', 'sign_in']).optional(),
});
export type AdminUsersListResponse = z.infer<typeof adminUsersListResponseSchema>;

export const adminUserApprovalResponseSchema = z.object({
  success: z.boolean(),
  plexUserId: z.string(),
  approved: z.boolean(),
});
export type AdminUserApprovalResponse = z.infer<typeof adminUserApprovalResponseSchema>;
