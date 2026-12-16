var REG_NONE = NewRegistrar('none');
var CF_REDIRECTS = NewDnsProvider('cloudflare_redirects', { manage_single_redirects: true });

D(
  'unfoldhq.dev',
  REG_NONE,
  DnsProvider(CF_REDIRECTS),
  DefaultTTL(1),
  AAAA('@', '100::', CF_PROXY_ON),
  AAAA('www', '100::', CF_PROXY_ON),
  AAAA('staging', '100::', CF_PROXY_ON),
  AAAA('docs', '100::', CF_PROXY_ON),
  AAAA('docs-staging', '100::', CF_PROXY_ON),

  TXT('@', 'v=spf1 include:_spf.mx.cloudflare.net ~all'),
  TXT('_dmarc', 'v=DMARC1; p=reject'),
  TXT('_gh-unfold-hq-o', '41a6656e33'),
  TXT('_visual-studio-marketplace-unfold-hq', '9fd376d4-57b2-4fd5-b9ad-29ed8c480bd2'),

  IGNORE('staging-app', 'CNAME'),
  IGNORE('_acme-challenge.**', 'TXT'),

  CF_SINGLE_REDIRECT(
    'www-to-apex',
    301,
    'http.host eq "www.unfoldhq.dev"',
    'concat("https://unfoldhq.dev", http.request.uri.path)',
  ),
);
