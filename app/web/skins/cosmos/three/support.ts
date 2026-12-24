import { calm } from '../../kit/prefs';

let works: boolean | null = null;
/** 這台裝置能不能畫 3D 場景。不能，或使用者要求減少動態效果時，就用簡單版。 */
export function canRender(): boolean {
  if (works === null) {
    const gl = document.createElement('canvas').getContext('webgl2');
    works = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return works && !calm();
}
