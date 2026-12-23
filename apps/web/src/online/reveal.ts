/** On a narrow screen a menu opens below the fold, so bring it into view. */
export const reveal = (menu: HTMLElement | null) => menu?.scrollIntoView?.({ block: 'nearest' });
