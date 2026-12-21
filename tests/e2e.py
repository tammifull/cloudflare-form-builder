"""通しの確認: フォームを作る→公開→回答を送る→一覧に出る→CSV が落ちる。
サーバー側の入力チェック・XSS・持ち主以外から見えないことも確かめる。

使い方: python3 tests/e2e.py http://127.0.0.1:8799 [スクショの接頭辞]
（Python 版 Playwright が必要: pip install playwright && playwright install chromium）
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1].rstrip('/') if len(sys.argv) > 1 else 'http://127.0.0.1:8788'
PREFIX = sys.argv[2] if len(sys.argv) > 2 else 'local'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots')
OUT = os.path.join(ROOT, 'tests', 'out')
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

XSS_TITLE = 'イベント申込 <img src=x onerror=alert(1)>'
XSS_LABEL = '<script>alert(1)</script>メモ'
XSS_ANSWER = '<img src=x onerror=alert("xss")>こんにちは'

results = []
dialogs = []


def check(name, ok, detail=''):
    results.append({'check': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''))


def add_field(page, type_, label, options=None, required=False):
    page.click('#add-btn')
    page.click(f'#add-menu [data-type="{type_}"]')
    card = page.locator('#fields .card').last
    card.locator('.label-input').fill(label)
    if required:
        card.locator('.req-toggle input').check()
    if options:
        # 既定の2つを書き換え、足りなければ追加
        for i, opt in enumerate(options):
            inputs = card.locator('.options input')
            if i >= inputs.count():
                card.locator('.add-option').click()
                card = page.locator('#fields .card').last
            card.locator('.options input').nth(i).fill(opt)


def preview_labels(page):
    return page.locator('#preview .f-field .f-label > span:first-child').all_inner_texts()


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1360, 'height': 1000}, accept_downloads=True, locale='ja-JP')
    page = ctx.new_page()
    page.on('dialog', lambda d: (dialogs.append(d.message), d.dismiss()) if d.type == 'alert' else d.accept())

    # 1. 作る
    page.goto(BASE + '/admin/')
    page.click('#new-form')
    page.wait_for_url('**/admin/edit?id=*')
    form_id = page.url.split('id=')[1]
    expect(page.locator('#save-status')).to_have_text('保存済み')
    page.fill('#title', XSS_TITLE)
    page.fill('#description', 'デモの参加申込です。')
    add_field(page, 'text', 'お名前', required=True)
    add_field(page, 'textarea', XSS_LABEL)
    add_field(page, 'radio', '参加のしかた', ['会場', 'オンライン'], required=True)
    add_field(page, 'select', '人数', ['1人', '2人', '3人'])
    add_field(page, 'checkbox', '興味のある話題', ['料金', '使い方', '事例'], required=True)
    check('項目を5つ追加できる', page.locator('#fields .card').count() == 5)

    # プレビューで XSS 文字列が文字として出る
    expect(page.locator('#preview .f-title')).to_have_text(XSS_TITLE)
    check('プレビューにタイトルの <img> が文字として出る', page.locator('#preview img').count() == 0,
          page.locator('#preview .f-title').inner_text())

    # 2. ドラッグで並べ替え（2番目の「メモ」を先頭へ）
    before = preview_labels(page)
    page.locator('#fields .card').nth(1).locator('.handle').drag_to(page.locator('#fields .card').nth(0))
    after_drag = preview_labels(page)
    check('ドラッグで並べ替えできる', after_drag[0] == XSS_LABEL and after_drag[1] == 'お名前',
          f'{before} -> {after_drag}')
    # ↓ボタンで戻す
    page.locator('#fields .card').nth(0).get_by_role('button', name='下へ').click()
    after_btn = preview_labels(page)
    check('↓ボタンで並べ替えできる', after_btn == before, f'{after_btn}')

    expect(page.locator('#save-status')).to_have_text('保存しました', timeout=5000)
    saved = page.request.get(f'{BASE}/api/admin/forms/{form_id}').json()
    check('並べ替えがサーバーに保存されている',
          [f['label'] for f in saved['draft']['fields']] == before,
          str([f['label'] for f in saved['draft']['fields']]))

    # 3. 公開
    page.click('#publish-btn')
    expect(page.locator('#public-url')).to_be_visible()
    public_url = page.locator('#public-url').input_value()
    check('公開URLが /f/<id> で出る', public_url.endswith(f'/f/{form_id}'), public_url)
    expect(page.locator('#publish-toast')).to_be_hidden(timeout=5000)
    page.evaluate('window.scrollTo(0, 0)')
    page.screenshot(path=os.path.join(SHOTS, f'{PREFIX}-1-editor.png'), full_page=True)

    # 4. 公開フォームで、まず空のまま送る（サーバーが必須漏れを返す）
    fp = ctx.new_page()
    fp.on('dialog', lambda d: (dialogs.append(d.message), d.dismiss()))
    fp.goto(public_url)
    expect(fp.locator('#form .f-title')).to_have_text(XSS_TITLE)
    fp.get_by_role('button', name='送信する').click()
    expect(fp.locator('.has-error').first).to_be_visible()
    err_count = fp.locator('.has-error').count()
    check('空で送ると必須3項目にエラーが出る（サーバーの判定）', err_count == 3, f'{err_count}件')
    fp.screenshot(path=os.path.join(SHOTS, f'{PREFIX}-2-form-errors.png'), full_page=True)

    # 入れて送る
    fp.get_by_label('お名前').fill('=HYPERLINK("http://example.com")')
    fp.get_by_label(XSS_LABEL).fill(XSS_ANSWER)
    fp.get_by_label('オンライン').check()
    fp.get_by_label('人数').select_option('2人')
    fp.get_by_label('料金').check()
    fp.get_by_label('事例').check()
    fp.screenshot(path=os.path.join(SHOTS, f'{PREFIX}-3-form-filled.png'), full_page=True)
    fp.get_by_role('button', name='送信する').click()
    expect(fp.locator('#done')).to_be_visible()
    check('正しく入れると送信できる', True)
    fp.screenshot(path=os.path.join(SHOTS, f'{PREFIX}-4-form-done.png'), full_page=True)

    # 5. API に直接おかしな値を送る（画面を通さない）
    api = f'{BASE}/api/public/forms/{form_id}'
    fields = {f['label']: f['id'] for f in saved['draft']['fields']}
    good = {fields['お名前']: '山田', fields['参加のしかた']: '会場', fields['興味のある話題']: ['料金']}

    def post(answers):
        r = ctx.request.post(api, data=json.dumps({'answers': answers}), headers={'content-type': 'application/json'})
        return r.status, r.json()

    count_before = len(page.request.get(f'{BASE}/api/admin/forms/{form_id}/responses').json()['responses'])
    cases = {
        '必須漏れ（お名前なし）': {k: v for k, v in good.items() if k != fields['お名前']},
        '選択肢にない値（ラジオ）': {**good, fields['参加のしかた']: '屋上'},
        '選択肢にない値（プルダウン）': {**good, fields['人数']: '100人'},
        '選択肢にない値（チェック）': {**good, fields['興味のある話題']: ['料金', 'ハック']},
        'チェックに文字列': {**good, fields['興味のある話題']: '料金'},
        'フォームにない項目': {**good, 'f_evil': 'x'},
        '文字数オーバー': {**good, fields['お名前']: 'あ' * 501},
    }
    for name, answers in cases.items():
        status, body = post(answers)
        check(f'サーバーが弾く: {name}', status == 400, f'{status} {json.dumps(body, ensure_ascii=False)}')
    count_after = len(page.request.get(f'{BASE}/api/admin/forms/{form_id}/responses').json()['responses'])
    check('弾いた送信は保存されていない', count_before == count_after, f'前 {count_before} 件 / 後 {count_after} 件')
    status, body = post(good)
    check('正しい値は API でも通る', status == 201, f'{status} {body}')

    # 6. 回答一覧
    page.goto(f'{BASE}/admin/responses?id={form_id}')
    expect(page.locator('#resp-count')).to_have_text('2件の回答')
    cell = page.locator('#resp-table td', has_text='こんにちは')
    check('一覧に回答の <img> が文字として出る', page.locator('#resp-table img').count() == 0 and XSS_ANSWER in cell.inner_text(),
          cell.inner_text())
    heads = page.locator('#resp-table th').all_inner_texts()
    check('一覧の見出しが項目名（並べ替え後の順）', heads == ['送信日時'] + before, str(heads))
    page.screenshot(path=os.path.join(SHOTS, f'{PREFIX}-5-responses.png'), full_page=True)

    # 7. CSV
    with page.expect_download() as dl:
        page.click('#csv-link')
    path = os.path.join(OUT, f'{PREFIX}-responses.csv')
    dl.value.save_as(path)
    raw = open(path, 'rb').read()
    text = raw.decode('utf-8-sig')
    lines = text.split('\r\n')
    check('CSV の先頭に BOM', raw[:3] == b'\xef\xbb\xbf')
    check('CSV の行数＝見出し1＋回答2', len([l for l in lines if l]) == 3, f'{len([l for l in lines if l])}行')
    check("CSV で数式が無効化されている（先頭に '）", '"\'=HYPERLINK' in text, lines[1][:80] if len(lines) > 1 else '')
    print('CSV:\n' + text)

    # 8. 別のブラウザ（cookie 違い）からは編集・一覧できない
    other = browser.new_context()
    s1 = other.request.get(f'{BASE}/api/admin/forms/{form_id}').status
    s2 = other.request.get(f'{BASE}/api/admin/forms/{form_id}/responses').status
    s3 = other.request.get(f'{BASE}/api/admin/forms/{form_id}/export').status
    s4 = other.request.put(f'{BASE}/api/admin/forms/{form_id}', data='{"title":"x","description":"","fields":[]}',
                           headers={'content-type': 'application/json'}).status
    lst = other.request.get(f'{BASE}/api/admin/forms').json()
    check('別の人からは定義・一覧・CSV・保存が 404', (s1, s2, s3, s4) == (404, 404, 404, 404), f'{s1} {s2} {s3} {s4}')
    check('別の人の一覧に出ない', lst['forms'] == [], str(lst))

    # 9. 別サイトからの書き込みは 403
    s5 = ctx.request.post(f'{BASE}/api/admin/forms/{form_id}/publish', headers={'origin': 'https://evil.example'}).status
    check('別サイトの Origin からの公開は 403', s5 == 403, str(s5))

    # 10. noindex
    r = ctx.request.get(public_url)
    check('公開フォームに X-Robots-Tag: noindex', 'noindex' in (r.headers.get('x-robots-tag') or ''), r.headers.get('x-robots-tag'))

    check('alert が1度も出ていない', not dialogs, str(dialogs))
    browser.close()

failed = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(failed)}/{len(results)} PASS  form_id={form_id}')
json.dump(results, open(os.path.join(OUT, f'{PREFIX}-results.json'), 'w'), ensure_ascii=False, indent=1)
sys.exit(1 if failed else 0)
