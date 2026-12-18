function samePage(a, b) {
  return Boolean(a && b) && a.screen === b.screen && a.caseId === b.caseId && a.seriesId === b.seriesId
    && a.overlay === b.overlay && a.inlineDetails === b.inlineDetails
    && a.caseForm === b.caseForm && a.importId === b.importId && a.reviewOnly === b.reviewOnly;
}

export function createNavigationTrail() {
  const pages = [];
  let index = -1;

  return {
    peek(direction) { return pages[index + direction]; },
    remember(page) {
      if (samePage(page, pages[index])) pages[index] = page;
    },
    visit(page, closing = false) {
      if (!page) return;
      if (samePage(page, pages[index])) pages[index] = page;
      else if (closing && samePage(page, pages[index - 1])) pages[--index] = page;
      else {
        pages.splice(index + 1);
        pages.push(page);
        if (pages.length > 60) pages.shift();
        index = pages.length - 1;
      }
    },
    move(direction) {
      if (pages[index + direction]) index += direction;
      return pages[index];
    },
    discard(direction) {
      if (!pages[index + direction]) return;
      pages.splice(index + direction, 1);
      if (direction < 0) index -= 1;
    },
    reset() { pages.length = 0; index = -1; },
  };
}
