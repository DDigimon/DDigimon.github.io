// Add native fragment links after the theme has wired its smooth-scrolling links.
document.addEventListener('DOMContentLoaded', () => {
  const index = document.querySelector('.blog-sections');
  const content = index.parentElement;
  const sidebar = document.querySelector('.blog-post__sidebar');
  const headings = [...content.querySelectorAll(':scope > h2[id], :scope > h3[id], :scope > h4[id]')];
  if (headings.length === 0) return;

  const list = index.querySelector('ul');
  const firstLevel = Math.min(...headings.map(heading => Number(heading.tagName[1])));
  for (const heading of headings) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    item.style.setProperty('--section-depth', Number(heading.tagName[1]) - firstLevel);
    link.setAttribute('href', '#' + heading.id);
    link.textContent = heading.textContent;
    item.append(link);
    list.append(item);
  }

  const inlinePosition = index.previousElementSibling;
  const disclosure = index.querySelector('details');
  // Match the theme's 925px desktop breakpoint.
  const desktop = window.matchMedia('(min-width: 57.8125em)');
  const placeIndex = () => {
    if (desktop.matches) {
      sidebar.prepend(index);
    } else if (inlinePosition) {
      inlinePosition.after(index);
    } else {
      content.prepend(index);
    }
    disclosure.open = desktop.matches;
  };

  placeIndex();
  desktop.addEventListener('change', placeIndex);
  index.hidden = false;
}, { once: true });
