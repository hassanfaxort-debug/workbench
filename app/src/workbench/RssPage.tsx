import React from 'react';
import { RssStreamPanel } from './components/RssStreamPanel';

export const RssPage: React.FC = () => {
  return (
    <div
      data-workbench-page="rss"
      className="w-full max-w-[1440px] mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-2 flex flex-col gap-4 z-[1]"
    >
      <RssStreamPanel fullPage />
    </div>
  );
};

export default RssPage;
