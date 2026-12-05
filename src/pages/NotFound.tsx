import React from 'react';
import { Link } from 'react-router-dom';

// Spec 015: an unknown address says so and offers a way back, instead of a blank page.
const NotFound: React.FC = () => (
  <div className="page-container min-h-screen">
    <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <h1 className="text-2xl font-medium tracking-tight text-[var(--text-color)] sm:text-3xl">Page not found</h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-[var(--muted-color)]">
        There is nothing at this address. Check the link, or go back to the home page.
      </p>
      <Link
        to="/"
        className="mt-8 flex items-center gap-2 rounded-xl bg-accent px-6 py-3 text-xs font-medium text-on-accent"
      >
        Go to the home page
      </Link>
    </div>
  </div>
);

export default NotFound;
