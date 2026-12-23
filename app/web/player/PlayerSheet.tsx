import { player, expand } from './engine';
import { Sheet } from '../ui';

export function PlayerSheet() {
  const { track, expanded } = player.use(state => state);
  return <Sheet open={expanded && Boolean(track)} onClose={() => expand(false)} title="正在播放">{track?.title}</Sheet>;
}
