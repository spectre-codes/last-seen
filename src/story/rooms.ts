// The way from one room to another, at the foot of each panel.
const ROOMS = [['', 'The film'], ['proof', 'All 173 buoys'], ['sealed', 'Predictions made in advance'], ['search', 'Plan a search']] as const;
export const roomLinks = (here: string): string => `<nav class="rooms" aria-label="Other parts">${ROOMS.filter(([k]) => k !== here).map(([k, name]) => `<a href="#${k && `/${k}`}">${name}</a>`).join('')}</nav>`;
