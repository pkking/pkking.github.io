#!/usr/bin/env python3
"""Extract rendered title + first-screen text (before first image) from built Hexo HTML.
Usage: extract_firstscreen.py <html_path> <out_txt>
"""
import sys, re, html

def strip_tags(s):
    s = re.sub(r'<script\b.*?</script>', ' ', s, flags=re.S | re.I)
    s = re.sub(r'<style\b.*?</style>', ' ', s, flags=re.S | re.I)
    s = re.sub(r'<[^>]+>', ' ', s)
    s = html.unescape(s)
    s = re.sub(r'\s+', ' ', s)
    return s.strip()

def main():
    if len(sys.argv) != 3:
        print('usage: extract_firstscreen.py <html_path> <out_txt>', file=sys.stderr)
        return 1
    src, out = sys.argv[1], sys.argv[2]
    s = open(src).read()
    # article h1 if present, fallback <title>
    m = re.search(r'<h1[^>]*>(.*?)</h1>', s, flags=re.S | re.I)
    title = strip_tags(m.group(1)) if m else ''
    if not title:
        m = re.search(r'<title[^>]*>(.*?)</title>', s, flags=re.S | re.I)
        title = strip_tags(m.group(1)) if m else ''
    # post-body inner until first image
    start = s.find('<div class="post-body')
    if start < 0:
        print('ERROR: post-body not found', file=sys.stderr)
        return 2
    tag_re = re.compile(r'<(/?)div\b[^>]*>', re.I)
    depth = 0
    end = None
    for mm in tag_re.finditer(s, start):
        if mm.group(1) == '/':
            depth -= 1
            if depth == 0:
                end = mm.end()
                break
        else:
            depth += 1
    body = s[start:end] if end else s[start:]
    body = re.sub(r'^<div[^>]*>', '', body, count=1)
    # cut at first image (cover)
    img_pos = body.find('<img')
    if img_pos >= 0:
        body = body[:img_pos]
    text = strip_tags(body)
    with open(out, 'w') as f:
        f.write('标题：' + title + '\n\n首屏：\n' + text + '\n')
    print('wrote ' + out + ' title_len=' + str(len(title)) + ' text_len=' + str(len(text)))
    return 0

if __name__ == '__main__':
    sys.exit(main())
