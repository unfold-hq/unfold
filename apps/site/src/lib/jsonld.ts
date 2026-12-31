import { LICENSE_ID, SITE_NAME, SITE_URL, SOURCE_URL } from '../config/site.ts';

export interface ArticleFacts {
  headline: string;
  published: string;
  updated: string;
}

export function articleSchema(
  article: ArticleFacts,
  description: string,
  inLanguage: string,
  url: string,
  image: string,
): Record<string, unknown> {
  const organisation = { '@type': 'Organization', name: SITE_NAME, url: `${SITE_URL}/` };
  return {
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: article.headline,
    description,
    inLanguage,
    image,
    mainEntityOfPage: url,
    datePublished: article.published,
    dateModified: article.updated,
    author: organisation,
    publisher: organisation,
  };
}

export function softwareSchema(description: string, inLanguage: string): Record<string, unknown>[] {
  const license = `https://spdx.org/licenses/${LICENSE_ID}.html`;
  return [
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}/#software`,
      name: SITE_NAME,
      description,
      inLanguage,
      url: `${SITE_URL}/`,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Kubernetes',
      license,
      isAccessibleForFree: true,
    },
    {
      '@type': 'SoftwareSourceCode',
      '@id': `${SITE_URL}/#source`,
      name: SITE_NAME,
      codeRepository: SOURCE_URL,
      programmingLanguage: ['Go', 'TypeScript'],
      license,
      targetProduct: { '@id': `${SITE_URL}/#software` },
    },
  ];
}

/** The way from the section to this page, which search engines show instead of the address. */
export function trailSchema(
  steps: readonly { name: string; url: string }[],
): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: steps.map(({ name, url }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: url,
    })),
  };
}
