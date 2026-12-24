export type PreviewBrowserTab = {
  id: string;
  url: string;
  title: string;
};

export type PreviewTab = {
  key: string;
  tabs: PreviewBrowserTab[];
  activeId: string;
};

