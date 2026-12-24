/** How players can reach the operator about their data, for example an email address. Fill in before launch. */
export const CONTACT: string = '';

/** True when built as a standalone static site (GitHub Pages), with no backend server. */
export const STATIC_ONLY: boolean = import.meta.env.MODE === 'pages';
