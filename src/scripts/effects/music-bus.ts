// 播放器与命令面板之间的解耦总线：用 window 自定义事件，不互相 import 内部状态。

export const MUSIC_COMMAND_EVENT = 'music:command';
export const MUSIC_STATE_EVENT = 'music:state';

export type MusicCommand = 'toggle' | 'play' | 'pause' | 'next' | 'prev';

export interface MusicStateDetail {
  playing: boolean;
  title: string;
  artist: string;
  index: number;
  count: number;
  collapsed: boolean;
}

export const sendMusicCommand = (command: MusicCommand): void => {
  window.dispatchEvent(new CustomEvent<MusicCommand>(MUSIC_COMMAND_EVENT, { detail: command }));
};

export const emitMusicState = (state: MusicStateDetail): void => {
  window.dispatchEvent(new CustomEvent<MusicStateDetail>(MUSIC_STATE_EVENT, { detail: state }));
};
