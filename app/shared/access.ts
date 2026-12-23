import { isPublicRank, rankLevel, requiredLevel, RANKS } from './ranks';

/** 全站唯一的權限判斷。伺服器用它放行，網頁只是照伺服器給的結果顯示。 */
export type Role = 'member' | 'auditor' | 'owner';

export type AccessViewer = {
  id: string;
  role: Role;
  /** 審核通過的獎銜；還沒通過是「無」。 */
  rank: string;
  canUpload: boolean;
};

export type AccessTrack = {
  requiredRank: string;
  isVip: boolean;
  isHidden: boolean;
  unlockCost: number;
  uploaderId: string;
};

/** play：可以聽。其餘是「差一步」：login 要登入、rank 獎銜不夠、battery 要電池解鎖、vip 要分享密碼。 */
export type TrackAccess = 'play' | 'login' | 'rank' | 'battery' | 'vip';

export const isStaff = (viewer: AccessViewer | null) => viewer?.role === 'auditor' || viewer?.role === 'owner';
export const isOwner = (viewer: AccessViewer | null) => viewer?.role === 'owner';
export const ownsTrack = (viewer: AccessViewer | null, track: AccessTrack) => Boolean(viewer && track.uploaderId && track.uploaderId === viewer.id);
export const canEditTrack = (viewer: AccessViewer | null, track: AccessTrack) => isOwner(viewer) || Boolean(viewer?.canUpload && ownsTrack(viewer, track));

/** 審核員為了審核內容，擁有最高瀏覽等級。 */
export const viewerLevel = (viewer: AccessViewer | null) => !viewer ? 0 : isStaff(viewer) ? RANKS.length - 1 : rankLevel(viewer.rank);

export function trackAccess(
  track: AccessTrack,
  viewer: AccessViewer | null,
  proof: { unlocked?: boolean; vip?: boolean; shared?: boolean } = {}
): TrackAccess {
  if (isOwner(viewer) || ownsTrack(viewer, track)) return 'play';
  if (viewerLevel(viewer) < requiredLevel(track.requiredRank)) return viewer ? 'rank' : 'login';
  if (track.isVip && !proof.vip) return 'vip';
  if (track.unlockCost > 0 && !proof.unlocked) {
    // 訪客沒有電池：從分享連結進來可以直接聽公開錄音，其餘請他登入。
    if (!viewer) return proof.shared && isPublicRank(track.requiredRank) ? 'play' : 'login';
    return 'battery';
  }
  return 'play';
}

/** 隱藏的錄音，只有獎銜到得了的會員、上傳者與超級管理員看得到。 */
export const isListed = (track: AccessTrack, viewer: AccessViewer | null) =>
  !track.isHidden || isOwner(viewer) || ownsTrack(viewer, track) || Boolean(viewer) && viewerLevel(viewer) >= requiredLevel(track.requiredRank);
