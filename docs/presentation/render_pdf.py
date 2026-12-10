#!/usr/bin/env python3
"""Render the presentation Markdown subset to PDF using an installed Chrome."""
import argparse
import html
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def inline(text):
    text = html.escape(text)
    text = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<a href="\2">\1</a>', text)
    text = re.sub(r'`([^`]+)`', r'<code>\1</code>', text)
    return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)


def render(path):
    lines = path.read_text(encoding='utf-8').splitlines()
    output, code, index = [], False, 0
    while index < len(lines):
        line = lines[index]
        if line.startswith('```'):
            output.append('</code></pre>' if code else '<pre><code>')
            code = not code
        elif code:
            output.append(html.escape(line) + '\n')
        elif not line.strip():
            pass
        elif re.match(r'^#{1,6} ', line):
            level = len(line) - len(line.lstrip('#'))
            output.append(f'<h{level}>{inline(line[level + 1:])}</h{level}>')
        elif line.startswith('|') and index + 1 < len(lines) and re.match(r'^\|[ :|\-]+\|$', lines[index + 1]):
            rows = []
            while index < len(lines) and lines[index].startswith('|'):
                row = lines[index]
                if not re.match(r'^\|[ :|\-]+\|$', row):
                    cells = row.strip('|').split('|')
                    tag = 'th' if not rows else 'td'
                    rows.append('<tr>' + ''.join(f'<{tag}>{inline(cell.strip())}</{tag}>' for cell in cells) + '</tr>')
                index += 1
            output.append('<table>' + ''.join(rows) + '</table>')
            continue
        elif re.match(r'^\s*(?:- |\d+\. )', line):
            output.append(f'<p class="item">{inline(line)}</p>')
        else:
            output.append(f'<p>{inline(line)}</p>')
        index += 1
    if code:
        raise ValueError(f'Unclosed code block: {path}')
    return '<section>' + '\n'.join(output) + '</section>'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='+', type=Path, help='Markdown files, in output order')
    parser.add_argument('-o', '--output', required=True, type=Path)
    parser.add_argument('--chrome', help='Chrome executable, if not in PATH')
    args = parser.parse_args()
    chrome = args.chrome or shutil.which('google-chrome') or shutil.which('chromium') or '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    if not Path(chrome).is_file():
        parser.error('Chrome or Chromium not found; pass --chrome')
    body = '\n'.join(render(path.resolve()) for path in args.inputs)
    style = '''<style>@page{size:A4;margin:18mm}body{font-family:"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#202b3a;font-size:10.5pt;line-height:1.6}h1{font-size:22pt;color:#14294a}h2{font-size:15pt;color:#2454a5;margin-top:22px}h3{font-size:12pt}h1,h2,h3{break-after:avoid}p{margin:6px 0}.item{margin-left:14px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eff3f8;padding:12px;font-family:monospace;font-size:8pt;break-inside:avoid}table{border-collapse:collapse;width:100%;font-size:9pt}td,th{border:1px solid #ccd5e1;padding:6px;text-align:left;vertical-align:top}tr{break-inside:avoid}a{color:#2454a5}section+section{break-before:page}</style>'''
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        source = Path(temp) / 'document.html'
        source.write_text('<meta charset="utf-8">' + style + body, encoding='utf-8')
        subprocess.run([chrome, '--headless', '--disable-gpu', '--no-pdf-header-footer', f'--print-to-pdf={args.output.resolve()}', source.as_uri()], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


if __name__ == '__main__':
    main()
