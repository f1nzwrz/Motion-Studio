import {Composition} from 'remotion';
import * as SceneModule from './generated/Scene.jsx';

// Tahan banting: terima "export default" atau export bernama "Scene"
const Scene = SceneModule.default ?? SceneModule.Scene;

// Kanvas desain selalu 1920x1080. 2K/4K dihasilkan lewat opsi `scale` saat render.
// FPS & durasi dikirim dari UI lewat props.
export const Root = () => (
  <Composition
    id="Main"
    component={Scene}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={150}
    defaultProps={{fps: 30, durationSec: 5, transparent: false}}
    calculateMetadata={({props}) => ({
      fps: props.fps,
      durationInFrames: Math.round(props.fps * props.durationSec),
    })}
  />
);
