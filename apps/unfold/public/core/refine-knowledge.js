/** What the page knows about the knowledge source before anybody looked in it. */
export const noKnowledge = () => ({ source: null, clients: null, client: '', query: '', items: [], picked: new Set(), busy: '', error: '' });
