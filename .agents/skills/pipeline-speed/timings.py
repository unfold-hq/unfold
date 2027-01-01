import json
import re
import subprocess
import sys
from datetime import datetime


def seconds(start, end):
    return int((datetime.fromisoformat(end.replace('Z', '+00:00')) - datetime.fromisoformat(start.replace('Z', '+00:00'))).total_seconds())


def report(repo, run_id):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repo) or not run_id.isdecimal():
        raise ValueError('Expected OWNER/REPO and a numeric run ID')
    base = f'repos/{repo}/actions/runs/{run_id}'
    run = json.loads(subprocess.check_output(['gh', 'api', base]))
    if run['status'] != 'completed' or run['run_attempt'] != 1:
        raise ValueError('Use a completed first attempt. Inspect reruns separately.')
    pages = json.loads(subprocess.check_output(['gh', 'api', '--paginate', '--slurp', base + '/jobs?per_page=100']))
    print(run['html_url'], run['event'], run['head_sha'], run['conclusion'], seconds(run['created_at'], run['updated_at']), 'seconds')
    print('finish_s  queue_s  busy_s  result  job')
    for job in sorted((j for page in pages for j in page['jobs']), key=lambda j: j['completed_at'] or ''):
        if job['conclusion'] == 'skipped' or not job['started_at'] or not job['completed_at']:
            print('-', '-', '-', job['conclusion'], job['name'])
            continue
        print(seconds(run['created_at'], job['completed_at']), seconds(job['created_at'], job['started_at']), seconds(job['started_at'], job['completed_at']), job['conclusion'], job['name'])


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit('Usage: python3 timings.py OWNER/REPO RUN_ID [RUN_ID ...]')
    for identifier in sys.argv[2:]:
        report(sys.argv[1], identifier)
