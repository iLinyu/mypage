// 可编辑内容全部放在 src/data/*.json。
// 可以通过 Pages CMS 的网页表单修改，也可以直接编辑这些 JSON 文件。
// 本文件只负责类型定义与把数据组装成 SITE。

import siteData from './data/site.json';
import profileData from './data/profile.json';
import musicData from './data/music.json';
import photosData from './data/photos.json';
import projectsData from './data/projects.json';
import friendsData from './data/friends.json';
import calendarData from './data/calendar.json';

export type SocialIcon = 'github' | 'mail' | 'rss' | 'link';

export interface SocialLink {
  label: string;
  href: string;
  icon: SocialIcon;
}

export interface Track {
  name: string;
  artist: string;
  url: string;
  cover: string;
}

export interface Photo {
  src: string;
  alt: string;
  caption: string;
  date: string;
}

export interface Project {
  name: string;
  description: string;
  href: string;
  label: string;
  cover: string;
  tags: string[];
}

export interface Friend {
  name: string;
  href: string;
  description: string;
}

export interface Profile {
  name: string;
  avatar: string;
  role: string;
  status: string;
  location: string;
  timezone: string;
  /** 站点开始运行的日期，格式 YYYY-MM-DD，用于计算运行天数 */
  since: string;
  headlineLead: string;
  headlineHighlight: string;
  bio: string;
  heroImage: string;
  heroAlt: string;
  /** 首页标题右侧的贴纸图片，留空则不显示 */
  stickerImage: string;
  /** 装饰贴纸图片（透明 PNG），留空则对应贴纸不显示 */
  lionSticker: string;
  courierSticker: string;
  sparkSticker: string;
}

export interface CalendarNote {
  /** YYYY-MM-DD */
  date: string;
  text: string;
}

export interface CalendarData {
  notes: CalendarNote[];
}

export interface SiteConfig {
  title: string;
  wordmark: string;
  tagline: string;
  description: string;
  author: string;
  url: string;
  twikooEnvId: string;
  favicon: string;
  ogImage: string;
  nav: { label: string; href: string }[];
  social: SocialLink[];
  profile: Profile;
  photos: Photo[];
  projects: Project[];
  friends: Friend[];
  calendar: CalendarData;
  music: {
    title: string;
    note: string;
    playlist: Track[];
  };
  analytics: {
    busuanzi: boolean;
  };
}

type CoreSettings = Omit<
  SiteConfig,
  'profile' | 'music' | 'photos' | 'projects' | 'friends' | 'calendar'
>;

export const SITE: SiteConfig = {
  ...(siteData as unknown as CoreSettings),
  profile: profileData as unknown as Profile,
  music: musicData as unknown as SiteConfig['music'],
  photos: photosData as unknown as Photo[],
  projects: projectsData as unknown as Project[],
  friends: friendsData as unknown as Friend[],
  calendar: calendarData as unknown as CalendarData,
};
