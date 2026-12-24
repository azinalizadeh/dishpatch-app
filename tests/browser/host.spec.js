import { test, expect } from '@playwright/test';
import { createApp } from '../../apps/api/server.js';

// Give this feature its own server so the suite does not share the five-board
// creation quota with unrelated feature files.
let server,baseURL;
test.beforeAll(async()=>{
  server=createApp({database:':memory:'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  baseURL=`http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async()=>{await new Promise(r=>server.close(r));});

test('private host controls update guests live, rotate invites and delete for everyone',async({browser})=>{
  const creator=await browser.newContext({baseURL}),host=await browser.newContext({baseURL}),guest=await browser.newContext({baseURL});
  const page=await host.newPage(),other=await guest.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));other.on('pageerror',e=>errors.push(e.message));
  try {
    const created=await (await creator.request.post('/api/events',{data:{title:'Host dinner',hostName:'Mina',date:'2035-01-01T18:00:00Z',slots:{main:2,side:0,salad:0,dessert:0,drinks:0}}})).json();
    const url='/events/'+created.event.id;
    await guest.request.post('/api/invites/'+created.invitePath.split('/').pop()+'/join',{data:{name:'Priya',needs:['Vegan']}});
    await page.goto(created.hostPath);
    await expect(page).toHaveURL(new RegExp(url+'$'));
    await expect(page.getByRole('link',{name:'Host settings'})).toBeVisible();
    await other.goto(url);
    await expect(other.getByText('Live · 2 here')).toBeVisible();
    await expect(other.getByRole('link',{name:'Host settings'})).toHaveCount(0);
    await other.getByRole('button',{name:'Claim open Mains slot 1',exact:true}).click();
    await other.getByLabel('Dish',{exact:true}).fill('Lentils');
    await other.getByRole('button',{name:'Claim slot',exact:true}).click();
    await page.getByRole('button',{name:"Remove Priya's claim",exact:true}).click();
    await expect(page.getByRole('heading',{name:"Remove Priya's claim?"})).toBeVisible();
    await page.getByRole('button',{name:'Remove claim',exact:true}).click();
    await expect(other.locator('.slot.claimed')).toHaveCount(0,{timeout:1000});
    await page.getByRole('link',{name:'Host settings'}).click();
    await expect(page.getByRole('switch',{name:'Lock the board'})).toBeEnabled();
    await page.getByRole('button',{name:'Add a side slot',exact:true}).click();
    await expect(other.getByRole('button',{name:'Claim open Sides slot 1'})).toBeVisible({timeout:1000});
    await expect(page.getByRole('button',{name:'Remove an empty side slot'})).toBeEnabled();
    await page.getByRole('button',{name:'Remove an empty side slot'}).click();
    await expect(other.getByRole('button',{name:'Claim open Sides slot 1'})).toHaveCount(0,{timeout:1000});
    await other.getByRole('button',{name:'Claim open Mains slot 1',exact:true}).click();
    await page.getByRole('switch',{name:'Lock the board'}).click();
    await expect(other.getByRole('dialog')).toHaveCount(0,{timeout:1000});
    await expect(other.locator('.locked-banner')).toContainText('Mina locked the board');
    await expect(other.locator('.slot.open').first()).toBeDisabled();
    await expect(other.locator('.availability').first()).toHaveText('Closed');
    await expect(page.getByRole('button',{name:'Add a main slot',exact:true})).toBeDisabled();
    await expect(page.getByRole('switch',{name:'Lock the board'})).toBeEnabled();
    await page.getByRole('switch',{name:'Lock the board'}).click();
    await expect(other.locator('.slot.open').first()).toBeEnabled({timeout:1000});
    await expect(page.getByRole('button',{name:'New link',exact:true})).toBeEnabled();
    await page.getByRole('button',{name:'New link',exact:true}).click();
    await expect(page.locator('.rotated-link')).toBeVisible();
    expect((await guest.request.get('/api/invites/'+created.invitePath.split('/').pop())).status()).toBe(404);
    await page.screenshot({path:'test-results/host-desktop.png'});
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await page.screenshot({path:'test-results/host-mobile-dark.png',fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(page.getByRole('button',{name:'Delete board',exact:true})).toBeEnabled();
    await page.getByRole('button',{name:'Delete board',exact:true}).click();
    await expect(page.getByLabel('Event name',{exact:true})).toBeFocused();
    await expect(page.getByRole('button',{name:'Delete for everyone'})).toBeDisabled();
    await page.getByLabel('Event name',{exact:true}).fill('host dinner');
    await expect(page.getByRole('button',{name:'Delete for everyone'})).toBeDisabled();
    await page.getByLabel('Event name',{exact:true}).fill('Host dinner');
    await page.screenshot({path:'test-results/host-confirm-mobile-dark.png'});
    await page.getByRole('button',{name:'Delete for everyone'}).click();
    await expect(page).toHaveURL(baseURL+'/');
    await expect(page.locator('#toast')).toHaveText('Board deleted');
    await expect(other.getByRole('heading',{name:'Nothing on this plate'})).toBeVisible({timeout:1000});
    expect(errors).toEqual([]);
  } finally {await creator.close();await host.close();await guest.close();}
});

test('guest direct settings URL and bad host links show the same generic not-found screen',async({browser})=>{
  const host=await browser.newContext({baseURL}),guest=await browser.newContext({baseURL});
  try {
    const created=await (await host.request.post('/api/events',{data:{title:'Private dinner',hostName:'Mina',date:'2035-01-01T18:00:00Z',slots:{main:1,side:0,salad:0,dessert:0,drinks:0}}})).json();
    await guest.request.post('/api/invites/'+created.invitePath.split('/').pop()+'/join',{data:{name:'Guest'}});
    const page=await guest.newPage();
    let copy;
    for (const route of ['/events/'+created.event.id+'/host','/events/missing/host','/h/'+'x'.repeat(43),'/unknown']) {
      await page.goto(route);
      await expect(page.getByRole('heading',{name:'Nothing on this plate'})).toBeVisible();
      await expect(page.locator('.plate')).toBeVisible();
      const content=await page.locator('#main').innerText();
      if (copy) expect(content).toBe(copy);else copy=content;
      await expect(page.getByRole('switch')).toHaveCount(0);
    }
  } finally {await host.close();await guest.close();}
});

test('host save failure keeps current settings and allows retry',async({browser})=>{
  const host=await browser.newContext({baseURL});
  try {
    const created=await (await host.request.post('/api/events',{data:{title:'Retry dinner',hostName:'Mina',date:'2035-01-01T18:00:00Z',slots:{main:1,side:0,salad:0,dessert:0,drinks:0}}})).json();
    const page=await host.newPage(),url='/events/'+created.event.id;
    await page.goto(url+'/host');
    await expect(page.getByRole('switch')).toBeEnabled();
    await page.route('**/api'+url,route=>route.request().method()==='PATCH'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:"Couldn't save — try again"})}):route.continue());
    await page.getByRole('switch').click();
    await expect(page.locator('#toast')).toContainText("Couldn't save");
    await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','false');
    await page.unroute('**/api'+url);
    await expect(page.getByRole('switch')).toBeEnabled();
    await page.getByRole('switch').click();
    await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','true');
  } finally {await host.close();}
});
