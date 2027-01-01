#!/usr/bin/env python3
"""WeTab 新标签页 → TabMark 导入 JSON 转换器。

用法：
    python -X utf8 scripts/wetab-import.py <wetab-full.json> <输出.json>

输入是 WeTab 扩展 IndexedDB `hitab` 库 `store` 表里 `store-icon` 键的完整 JSON，
外层可以带一个 { icon, login } 包装（见 .wetab-full.json）。

转换规则：
  - 「主页」分类里的 site 直接进网格顶层，folder-icon 转成 TabMark 文件夹
  - 站点和文件夹的交替顺序通过 grid.layout 的 order 还原
    （TabMark 默认把所有书签排在文件夹前面，不给布局就丢顺序）
  - 嵌套文件夹摊平成「父 / 子」命名：TabMark 的文件夹只有一层
  - WeTab 小组件（widget）无法迁移，跳过并统计
  - dockIdList 里的站点标成 isPinned（进底部 Dock）
  - bgImage 下载后内嵌为 PNG data URL，避免换设备后图标失效
"""

import base64
import json
import sys
import urllib.request
import uuid
from datetime import datetime, timezone

# WeTab 自定义图标有的很大，超过这个体积就不内嵌，交给 Chrome 缓存兜底
MAX_ICON_BYTES = 512 * 1024


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')


def fix_url(raw: str) -> str:
    """WeTab 里存过被 HTML 转义多次的 URL（当当网那个），还原成可用地址。"""
    url = (raw or '').strip()
    for _ in range(3):
        url = url.replace('&amp;', '&')
    return url


class IconFetcher:
    """按需下载图标并转成 data URL，同 URL 只下一次。"""

    def __init__(self) -> None:
        self.cache: dict[str, str | None] = {}
        self.failed = 0
        self.skipped = 0

    def get(self, url: str | None) -> str | None:
        if not url:
            return None
        if url in self.cache:
            return self.cache[url]
        value = self._fetch(url)
        self.cache[url] = value
        return value

    def _fetch(self, url: str) -> str | None:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=10) as res:
                data = res.read(MAX_ICON_BYTES + 1)
        except Exception:
            self.failed += 1
            return None

        if len(data) > MAX_ICON_BYTES:
            self.skipped += 1
            return None
        if not data.startswith(b'\x89PNG'):
            # 只收 PNG：TabMark 的自定义图标识别的是 data:image/png
            self.skipped += 1
            return None
        return 'data:image/png;base64,' + base64.b64encode(data).decode()


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2

    src_path, out_path = sys.argv[1], sys.argv[2]
    with open(src_path, encoding='utf-8') as f:
        raw = json.load(f)

    icon = raw.get('icon', raw)
    categories = icon.get('icons', [])
    dock_ids = set(icon.get('dockIdList') or [])

    home = next((c for c in categories if c.get('name') == '主页'), None)
    if home is None:
        print('未找到「主页」分类，无法确定要迁移哪些站点', file=sys.stderr)
        return 1

    stamp = now_iso()
    fetcher = IconFetcher()
    bookmarks: list[dict] = []
    groups: list[dict] = []
    # tileId → 顺序，用来还原 WeTab 里站点和文件夹的交替排列
    layout: dict[str, dict] = {}
    skipped_widgets = 0
    order = 0

    def next_order() -> int:
        nonlocal order
        order += 1
        return order

    def add_site(site: dict, group_id: str | None, placed: bool = False) -> None:
        bookmark = {
            'id': str(uuid.uuid4()),
            'url': fix_url(site.get('target')),
            'title': (site.get('name') or site.get('target') or '').strip(),
            'tags': [],
            'groupId': group_id,
            'isPinned': site.get('id') in dock_ids,
            'isArchived': False,
            'clickCount': 0,
            'createdAt': stamp,
            'updatedAt': stamp,
        }
        favicon = fetcher.get(site.get('bgImage'))
        if favicon:
            bookmark['favicon'] = favicon
        bookmarks.append(bookmark)
        # 只有顶层的项需要占网格位置；文件夹内的成员不单独成块
        if not placed:
            layout[f'bm:{bookmark["id"]}'] = {'w': 1, 'h': 1, 'order': next_order()}

    def add_folder(title: str, children: list[dict]) -> None:
        group = {
            'id': str(uuid.uuid4()),
            'title': title,
            'createdAt': stamp,
            'updatedAt': stamp,
        }
        groups.append(group)
        layout[f'folder:{group["id"]}'] = {'w': 1, 'h': 1, 'order': next_order()}
        add_children(children, group['id'])

    def add_children(children: list[dict], group_id: str | None, prefix: str = '') -> None:
        """把一层的子项写进库；嵌套文件夹摊平后仍归属于同一个父组。"""
        nonlocal skipped_widgets
        for child in children:
            kind = child.get('type')
            if kind == 'site':
                add_site(child, group_id, placed=group_id is not None)
            elif kind == 'folder-icon':
                # 嵌套文件夹：成员并入当前组，用名字前缀保留层级语义
                sub_title = (child.get('name') or '文件夹').strip()
                add_children(child.get('children', []), group_id, f'{prefix}{sub_title} / ')
            else:
                skipped_widgets += 1

    # 「主页」里的文件夹没有名字（WeTab 里都是默认的「文件夹」），
    # 用里面第一个站点或数量命名，比一堆同名的「文件夹」好认。
    for child in home.get('children', []):
        kind = child.get('type')
        if kind == 'site':
            add_site(child, None)
        elif kind == 'folder-icon':
            add_folder(folder_title(child), child.get('children', []))
        else:
            skipped_widgets += 1

    payload = {
        'schemaVersion': 2,
        'deviceId': 'wetab-import',
        'generatedAt': stamp,
        'bookmarks': bookmarks,
        'tags': [],
        'tabGroups': groups,
        'tabGroupItems': [],
        'grid': {'layout': layout},
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    with_icon = sum(1 for b in bookmarks if b.get('favicon'))
    pinned = [b['title'] for b in bookmarks if b['isPinned']]
    print(f'书签 {len(bookmarks)} 个，文件夹 {len(groups)} 个')
    print(f'内嵌图标 {with_icon} 个；抓取失败 {fetcher.failed}，跳过 {fetcher.skipped}')
    print(f'置顶（Dock）{len(pinned)} 个：{pinned}')
    print(f'跳过 WeTab 小组件 {skipped_widgets} 个')
    print(f'已写入 {out_path}')
    return 0


def folder_title(node: dict) -> str:
    """WeTab 的文件夹大多叫「文件夹」，用里面的首个站点名代替。"""
    name = (node.get('name') or '').strip()
    children = [c for c in node.get('children', []) if c.get('type') == 'site']
    if name and name != '文件夹':
        return name
    if children:
        return (children[0].get('name') or '文件夹').strip()[:24]
    return '文件夹'


if __name__ == '__main__':
    raise SystemExit(main())
