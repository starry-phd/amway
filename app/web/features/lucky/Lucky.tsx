import { Sheet } from '../../ui';

export function Lucky({ open, onClose }: { open: boolean; onClose: () => void }) { return <Sheet open={open} onClose={onClose} title="召喚繁星">製作中</Sheet>; }
