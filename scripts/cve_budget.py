import json
import os
import sys
from collections import Counter
from datetime import date, datetime, timezone

import yaml

SEVERITIES = ['critical', 'high', 'medium', 'low']
TROUBLESHOOTING = 'https://github.com/unfold-hq/unfold/blob/development/docs/operations/ci-troubleshooting.md'
VEX_GUIDE = 'https://github.com/unfold-hq/unfold/blob/development/apps/unfold/ops/vex/README.md'


def budget_for(budgets, image, today=None):
    budget = {**(budgets.get('defaults') or {}), **((budgets.get('images') or {}).get(image) or {})}
    if budget.get('mode') not in ('enforce', 'report'):
        raise ValueError(f'the CVE budget of {image} needs mode enforce or report, got {budget.get("mode")!r}')
    if 'until' in budget:
        if budget['mode'] != 'report':
            raise ValueError(f'the CVE budget of {image} sets until, which only a report budget can carry')
        until = budget['until'] if isinstance(budget['until'], date) else date.fromisoformat(str(budget['until']))
        budget['until'] = until.isoformat()
        if (today or datetime.now(timezone.utc).date()) > until:
            budget['mode'] = 'enforce'
    return budget


def findings(report):
    unique = {}
    for match in report.get('matches', []):
        vulnerability, artifact = match['vulnerability'], match['artifact']
        key = (vulnerability['id'], artifact['name'], artifact['version'])
        if key in unique:
            continue
        fix = vulnerability.get('fix') or {}
        unique[key] = {
            'id': vulnerability['id'],
            'severity': vulnerability.get('severity', '').lower(),
            'aliases': sorted({related['id'] for related in match.get('relatedVulnerabilities') or [] if related.get('id') and related['id'] != vulnerability['id']}),
            'url': vulnerability.get('dataSource', ''),
            'package': artifact['name'],
            'version': artifact['version'],
            'type': artifact.get('type', ''),
            'fixedIn': list(fix.get('versions') or []),
            'location': next((location.get('path') for location in artifact.get('locations') or [] if location.get('path')), ''),
        }
    order = {severity: rank for rank, severity in enumerate(SEVERITIES)}
    return sorted(unique.values(), key=lambda finding: (order.get(finding['severity'], len(SEVERITIES)), finding['id'], finding['package']))


def verdict(budget, found):
    over = {severity: found.get(severity, 0) for severity in SEVERITIES if severity in budget and found.get(severity, 0) > int(budget[severity])}
    return over


def advisory_link(identifier, fallback):
    if identifier.startswith('GHSA-'):
        return f'https://github.com/advisories/{identifier}'
    if identifier.startswith('CVE-'):
        return f'https://nvd.nist.gov/vuln/detail/{identifier}'
    return fallback


def cell(text):
    return str(text).replace('|', '\\|').replace('\n', ' ')


def finding_row(finding):
    link = advisory_link(finding['id'], finding['url'])
    name = f'[{finding["id"]}]({link})' if link else finding['id']
    aliases = f' ({", ".join(finding["aliases"])})' if finding['aliases'] else ''
    fixed = ', '.join(finding['fixedIn']) if finding['fixedIn'] else 'no fix released'
    kind = f' ({finding["type"]})' if finding['type'] else ''
    where = f'`{cell(finding["location"])}`' if finding['location'] else ''
    return f'| {finding["severity"]} | {name}{cell(aliases)} | `{cell(finding["package"])}`{cell(kind)} | {cell(finding["version"])} | {cell(fixed)} | {where} |'


def findings_table(rows):
    return ['| Severity | Vulnerability | Package | Installed | Fixed in | Where |', '| --- | --- | --- | --- | --- | --- |', *[finding_row(finding) for finding in rows]]


def short(finding):
    return f'{finding["id"]} in {finding["package"]} {finding["version"]}'


def identity(finding):
    return (finding['id'], finding['package'])


def baseline_identities(path):
    if not path:
        return None
    try:
        with open(path, encoding='utf-8') as handle:
            return {identity(finding) for finding in findings(json.load(handle))}
    except (OSError, KeyError, TypeError, AttributeError, json.JSONDecodeError):
        return None


def baseline_state(requested, inherited_keys):
    if not requested:
        return 'none'
    return 'unavailable' if inherited_keys is None else 'used'


def totals_text(over):
    return ', '.join(f'{count} {severity}' for severity, count in over.items())


def headline(image, budget, over, baseline, absolute_over):
    enforcing = budget['mode'] == 'enforce'
    if not over:
        if baseline == 'used' and absolute_over:
            return f'✅ **{image} adds no finding over its CVE budget.** The image is still over the absolute budget ({totals_text(absolute_over)}), but every one of those findings is inherited from the base commit.'
        if baseline == 'used':
            return f'✅ **{image} adds no finding over its CVE budget, and is within it.**'
        return f'✅ **{image} is within its CVE budget.**'
    what = 'adds findings over its CVE budget' if baseline == 'used' else 'is over its CVE budget'
    return f'{"❌" if enforcing else "⚠️"} **{image} {what}: {totals_text(over)}.**{"" if enforcing else " The budget only reports, so the job does not fail."}'


def scope_note(baseline, base_reference):
    if baseline == 'used':
        return f'This gate counts only the findings the change adds: a finding whose vulnerability and package the image of the base commit (`{base_reference}`) also has is inherited and does not count. The release train, the run on `development` and the publication hold the image to the absolute budget.'
    if baseline == 'unavailable':
        return f'The image of the base commit (`{base_reference}`) could not be built or scanned, so this gate holds the image to the absolute budget and every finding counts.'
    return ''


def summary_lines(image, reference, scanner, budget, found, over, added, inherited, suppressed, baseline, base_reference, absolute_over):
    scanned = f'Grype {scanner} scanned `{reference}`.' if scanner else f'Grype scanned `{reference}`.'
    lines = [f'### CVE budget: {image}', '', headline(image, budget, over, baseline, absolute_over), '', scanned, '']
    note = scope_note(baseline, base_reference)
    if note:
        lines += [note, '']
    if baseline == 'used':
        lines += ['| Severity | Found | Inherited | Added | Budget | |', '| --- | --- | --- | --- | --- | --- |']
        added_count = Counter(finding['severity'] for finding in added)
        inherited_count = Counter(finding['severity'] for finding in inherited)
        for severity in SEVERITIES:
            mark = '❌' if severity in over else ('✅' if severity in budget else '')
            lines.append(f'| {severity} | {found.get(severity, 0)} | {inherited_count.get(severity, 0)} | {added_count.get(severity, 0)} | {budget.get(severity, "none")} | {mark} |')
    else:
        lines += ['| Severity | Found | Budget | |', '| --- | --- | --- | --- |']
        for severity in SEVERITIES:
            mark = '❌' if severity in over else ('✅' if severity in budget else '')
            lines.append(f'| {severity} | {found.get(severity, 0)} | {budget.get(severity, "none")} | {mark} |')
    blocking = [finding for finding in added if finding['severity'] in over]
    rest = [finding for finding in added if finding['severity'] not in over]
    if blocking:
        lines += ['', '#### What is over the budget', '', *findings_table(blocking)]
        lines += ['', f'To fix it: move the package to a fixed version, or remove it when the image does not need it. When no fix is released and the image never runs the vulnerable code, add a reviewed [OpenVEX statement]({VEX_GUIDE}). Never raise the budget. [CI troubleshooting]({TROUBLESHOOTING}) has the steps.']
    if inherited:
        lines += ['', f'<details><summary>{len(inherited)} finding(s) inherited from the base commit</summary>', '', *findings_table(inherited), '', '</details>']
    if rest:
        lines += ['', f'<details><summary>{len(rest)} other finding(s) within the budget</summary>', '', *findings_table(rest), '', '</details>']
    lines += ['', f'{suppressed} finding(s) left out by reviewed OpenVEX statements.', '']
    return lines


def main(report_path, budgets_path, image, reference, output_path, baseline_path=None, base_reference=''):
    with open(budgets_path, encoding='utf-8') as handle:
        budget = budget_for(yaml.safe_load(handle) or {}, image)
    with open(report_path, encoding='utf-8') as handle:
        report = json.load(handle)
    all_findings = findings(report)
    inherited_keys = baseline_identities(baseline_path)
    baseline = baseline_state(bool(baseline_path), inherited_keys)
    inherited = [finding for finding in all_findings if baseline == 'used' and identity(finding) in inherited_keys]
    counted = [finding for finding in all_findings if finding not in inherited]
    found = Counter(finding['severity'] for finding in all_findings)
    counted_found = Counter(finding['severity'] for finding in counted)
    absolute_over = verdict(budget, found)
    over = verdict(budget, counted_found)
    predicate = {
        'image': image,
        'reference': reference,
        'scanner': {'name': 'grype', 'version': (report.get('descriptor') or {}).get('version', '')},
        'budget': {key: budget[key] for key in ['mode', 'until', *SEVERITIES] if key in budget},
        'counts': 'findings-added-against-base' if baseline == 'used' else 'all-findings',
        'baseline': {'state': baseline, 'reference': base_reference} if baseline != 'none' else {'state': baseline},
        'found': {severity: found.get(severity, 0) for severity in SEVERITIES},
        'counted': {severity: counted_found.get(severity, 0) for severity in SEVERITIES},
        'suppressedByVex': len(report.get('ignoredMatches', [])),
        'met': not over,
    }
    with open(output_path, 'w', encoding='utf-8') as handle:
        json.dump(predicate, handle, indent=2)
    lines = summary_lines(image, reference, predicate['scanner']['version'], budget, found, over, counted, inherited, predicate['suppressedByVex'], baseline, base_reference, absolute_over)
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as handle:
            handle.write('\n'.join(lines) + '\n')
    print('\n'.join(lines))
    if baseline == 'unavailable':
        print(f'::warning title=CVE budget: {image}::The image of the base commit could not be built or scanned, so {image} is held to the absolute CVE budget.')
    named = '; '.join(short(finding) for finding in counted if finding['severity'] in over)
    what = 'adds findings over its CVE budget' if baseline == 'used' else 'is over its CVE budget'
    if over and budget['mode'] == 'enforce':
        print(f'::error title=CVE budget: {image}::{image} {what}: {totals_text(over)} ({named})')
        return 1
    if over:
        until = f' until {budget["until"]}, when it enforces again' if 'until' in budget else ''
        print(f'::warning title=CVE budget: {image}::{image} {what}, which only reports{until}: {totals_text(over)} ({named})')
    elif absolute_over:
        print(f'::warning title=CVE budget: {image}::{image} is over the absolute CVE budget with findings inherited from the base commit ({totals_text(absolute_over)}); the release train and publication still fail on them.')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main(*sys.argv[1:8]))
    except (OSError, ValueError, KeyError, json.JSONDecodeError, yaml.YAMLError) as error:
        print(f'::error::The CVE gate could not reach a verdict: {error}. This is not a pass.')
        sys.exit(2)
