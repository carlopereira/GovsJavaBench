import csv
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errors=[]
    page.on('pageerror',lambda error:errors.append(error))
    page.goto(Path('index.html').resolve().as_uri())
    assert not errors,errors
    print('Opening',page.locator('#verdict').inner_text(),page.locator('#summaryBox').inner_text())
    assert page.locator('#perguntas li').count()==10
    assert page.locator('#aws').bounding_box()['y']<page.locator('#capacidade').bounding_box()['y']
    assert page.locator('#hostInfo tr').count()==21
    page.screenshot(path='.local/desktop.png')
    for n in [100000,1000000]:
        page.locator(f'[data-v="{n}"]').click()
        assert page.locator('#scale').input_value()==str(n)
        for k in ['ops_s','mean_ms','p50','p95','p99']:
            page.locator(f'[data-v="{k}"]').click()
            assert page.locator('.bars').count()==(8 if k=='ops_s' else 7)
        for op in ['load','profile','portfolio','report','issue','settle','transfer','mixed']:
            page.select_option('#phase',op)
            assert page.locator('#raw tbody tr').count()==8
        for limit in [1,5,10,50,250,100]:
            page.select_option('#slo',str(limit))
            assert page.locator('#openTable tbody tr').count()==6
            assert page.locator('#typeCosts tbody tr').count()==7
            for value in page.locator('#demand option').evaluate_all('els=>els.map(el=>el.value)'):
                page.select_option('#demand',value)
                assert all(x not in page.locator('body').inner_text() for x in ['NaN','undefined','Infinity'])
        for control,v in [('duty','10'),('util','50'),('factor','2')]:
            page.select_option('#'+control,v)
        page.locator('#reset').click()
        assert page.locator('#demand').input_value()=='10000'
        assert page.locator('#factor').input_value()=='1'
        assert page.locator('#sensitivity tbody tr').count()==5
    assert not errors,errors
    for button in ['#download','#json']:
        with page.expect_download() as saved:
            page.locator(button).click()
        f=saved.value.path()
        if button=='#download':
            rows=list(csv.DictReader(f.open()))
            assert len(rows)==352
            original=list(csv.DictReader(Path('results/observations.csv').open()))
            for a,b in zip(rows,original):
                assert a['series']==b['series'] and float(a['ops_s'])==float(b['ops_s'])
        else:
            bundle=json.loads(f.read_text())
            assert len(bundle['screening']['runs'])==16 and len(bundle['confirmation']['runs'])==4
    page.locator('[data-v="ops_s"]').click()
    page.evaluate('window.scrollTo(0,0)')
    for w in [320,375,390,720,760,930,1024,1440]:
        page.set_viewport_size({'width':w,'height':950})
        assert page.evaluate('document.body.scrollWidth')<=w,w
        if w==390:
            page.screenshot(path='.local/mobile.png')
    for selector in ['#aws','#capacidade','#operacoes','#recursos','#metodo','#perguntas']:
        page.evaluate('id=>document.querySelector(id).scrollIntoView()',selector)
        page.screenshot(path='.local/'+selector[1:]+'.png')
    assert not errors,errors
    browser.close()
    print('Page and downloads verified.')
