import React from 'react';
import { BookmarkHub } from './components/BookmarkHub';

export const BookmarksPage: React.FC = () => {
  return (
    <div
      data-workbench-page="bookmarks"
      className="w-full max-w-[1440px] mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-2 flex flex-col gap-4 z-[1]"
    >
      <BookmarkHub fullPage />
    </div>
  );
};

export default BookmarksPage;
