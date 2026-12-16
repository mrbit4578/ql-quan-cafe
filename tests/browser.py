"""Optional Chromium verification. Requires Playwright Python and Poppler CLI."""
import os, re, socket, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(page, path):
    out = page.pdf(path=str(path), prefer_css_page_size=True, print_background=True)
    assert out.startswith(b"%PDF")
    meta = subprocess.check_output(["pdfinfo", str(path)], text=True)
    width = float(re.search(r"Page size:\s*(\d+(?:\.\d+)?)",meta).group(1))*25.4/72
    text = subprocess.check_output(["pdftotext","-layout",str(path),"-"],text=True)
    print(path.name, round(width,2), "mm", " ".join(text.split())[:155],flush=True)
    assert abs(width-80)<0.6 and "CÀ PHÊ THU XƯA" in text and "Cà Phê Cốt Dừa" in text
    assert "Đăng xuất" not in text and "Sơ đồ bàn" not in text
    return text

def run(b, url, temp):
    t=b.new_page(viewport={"width":1360,"height":850})
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.set_default_timeout(4000)
    t.add_init_script("window.print=()=>{sessionStorage.printCalls=Number(sessionStorage.printCalls||0)+1}")
    t.goto(url)
    def click(a,id=None):
        t.locator('[data-a="'+a+'"]'+('' if id is None else '[data-id="'+id+'"]')).first.click()
    def field(name):return t.locator('dialog [name="'+name+'"]')
    def submit():
        t.locator('dialog button[type=submit], dialog button:not([type])').first.click()
        expect(t.locator("body")).not_to_have_attribute("aria-busy","true")
    def printed(count,path):
        click('print')
        expect(t.locator("body")).not_to_have_attribute("aria-busy","true")
        assert t.evaluate("Number(sessionStorage.printCalls)")==count
        return check(t,temp/path)
    t.select_option('#login [name=branch]','ct')
    click('demo','admin')
    t.click('#login .primary')
    click('start')
    field('opening').fill('100000')
    submit()
    expect(t.locator('.desk')).to_have_count(12)
    click('area','A002')
    expect(t.locator('.desk')).to_have_count(8)
    click('area','A001')
    peer=b.new_page(viewport={"width":390,"height":844})
    peer.on('pageerror',lambda e:errors.append(str(e)))
    peer.goto(url)
    peer.select_option('#login [name=branch]','ct')
    peer.click('[data-a=demo][data-id=waiter]')
    peer.click('#login .primary')
    expect(peer.locator('.desk')).to_have_count(12)
    expect(peer.locator('[data-a=page]')).to_have_count(1)
    click('table','T001')
    t.fill('#search','cot dua')
    expect(t.locator('.product')).to_have_count(1)
    click('qty','1')
    click('add','M001')
    expect(t.locator('.ticket')).to_contain_text('30.000')
    expect(peer.locator('.occupied')).to_have_count(1, timeout=8500)
    peer.locator('.occupied').click()
    expect(peer.locator('.ticket')).to_contain_text('30.000')
    expect(peer.locator('[data-a=pay]')).to_have_count(0)
    peer.close()
    print('PASS second browser context sees A1 by polling, waiter cannot take payment')
    click('view')
    text=printed(1,'tam.pdf')
    assert 'PHIẾU TẠM' in text
    click('pay')
    field('amount').fill('10000')
    field('tender').fill('20000')
    keys=[]
    def cut_once(route):
        body=route.request.post_data_json
        if body['action']=='write' and body['p']['op']=='pay':
            keys.append(body['p']['key'])
            if len(keys)==1:
                assert route.fetch().ok
                return route.abort('failed')
        route.continue_()
    t.route('**/api/pos',cut_once)
    submit()
    expect(t.locator('[data-a=retry]')).to_be_visible()
    t.reload()
    click('retry')
    expect(t.locator("body")).not_to_have_attribute("aria-busy","true")
    assert len(keys)==2 and keys[0]==keys[1]
    t.unroute('**/api/pos',cut_once)
    print('PASS simulated lost response after server commit, reload, same key retry')
    click('table','T001')
    expect(t.locator('.ticket')).to_contain_text('20.000')
    click('pay')
    field('method').select_option('bank')
    submit()
    text=printed(2,'bill.pdf')
    assert 'HÓA ĐƠN' in text and 'BẢN IN LẠI' not in text and 'Chuyển khoản' in text and 'Thối lại' in text
    click('page','report')
    expect(t.locator('.stat').first).to_contain_text('30.000')
    expect(t.locator('main section').first.locator('tbody tr')).to_have_count(2)
    click('view')
    text=printed(3,'lai.pdf')
    assert 'BẢN IN LẠI' in text and 'Lần in 2' in text
    click('period','month')
    with t.expect_download() as event:click('csv','items')
    assert event.value.path().read_bytes().startswith(b'\xef\xbb\xbf')
    click('page','admin')
    click('edit','M001')
    field('price').fill('19000')
    submit()
    expect(t.locator('tbody tr').first).to_contain_text('19.000')
    click('entity','stock')
    click('stock','M001')
    field('qty').fill('10')
    field('reason').fill('Test đầu kỳ')
    submit()
    expect(t.locator('main section').first.locator('tbody tr').first).to_contain_text('10')
    click('page','shift')
    click('close')
    field('counted').fill('110000')
    submit()
    expect(t.locator('main')).to_contain_text('Chưa có ca')
    click('page','audit')
    expect(t.locator('main')).to_contain_text('REPRINT')
    t.set_viewport_size({"width":390,"height":844})
    for name in ['audit','shift','report','admin','floor']:
        click('page',name)
        expect(t.locator("body")).not_to_have_attribute("aria-busy","true")
        assert t.evaluate("document.documentElement.scrollWidth<=innerWidth"),name
    click('table','T001')
    click('scroll-ticket')
    assert t.evaluate("document.documentElement.scrollWidth<=innerWidth")
    t.locator('[data-a=logout]:visible').click()
    t.select_option('#login [name=branch]','sg')
    click('demo','admin')
    t.click('#login .primary')
    expect(t.locator('.top')).to_contain_text('Sài Gòn')
    click('page','report')
    expect(t.locator('.stat').first).to_contain_text('0 ₫')
    print('PASS browser inventory and separate branches')
    assert not errors,errors
    print('PASS Chromium · login, shift, floor, search, qty, split payment, receipts, CSV, menu, audit, 390px',flush=True)

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as d, sync_playwright() as p:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        env=dict(os.environ,PORT=str(port),POS_FILE=d+'/db.json',POS_MODE='file',NODE_ENV='test',VERCEL='',
                 POS_BRANCHES='[{"id":"sg","name":"Sài Gòn"},{"id":"ct","name":"Cần Thơ"}]')
        server=subprocess.Popen(['node','server.js'],env=env)
        try:
            browser=p.chromium.launch(executable_path=os.getenv('CHROME') or None)
            print('Chromium',browser.version)
            output=Path(os.getenv('RECEIPTS_DIR',d))
            output.mkdir(exist_ok=True,parents=True)
            run(browser,'http://127.0.0.1:'+str(port),output)
            browser.close()
        finally:
            server.terminate()
            server.wait()
