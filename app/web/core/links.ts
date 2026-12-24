/** 站內網址集中在這裡，頁面不自己拼字串。 */
const e = encodeURIComponent;
export const to = {
  home: '/', track: (id: string) => `/track/${e(id)}`, speakers: '/speakers', speaker: (name: string) => `/speaker/${e(name)}`,
  ask: '/ask', askSpeaker: (name: string) => `/speaker/${e(name)}#ask`,
  rankings: '/rankings', notifications: '/notifications', battery: '/battery', team: '/me/team', changelog: '/changelog', install: '/install', guide: '/guide', crowns: '/crowns',
  settings: '/settings', me: '/me', editProfile: '/me/edit', history: '/me/history', favorites: '/me/favorites', card: '/me/card',
  manage: '/manage', manageAt: (section: string) => `/manage/${section}`, newTrack: '/studio/new', editTrack: (id: string) => `/studio/${e(id)}`, studio: '/studio'
};
