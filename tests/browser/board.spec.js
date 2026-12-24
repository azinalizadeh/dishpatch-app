import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../../apps/api/server.js';

test('host and guest boards stay live, render claims, catch up offline and resync old gaps',async({browser})=>{
  test.setTimeout(60000);
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-browser-')),database=path.join(dir,'test.sqlite');
  const server=createApp({database}); await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`,db=new DatabaseSync(database);
  const hostContext=await browser.newContext(),guestContext=await browser.newContext();
  const host=await hostContext.newPage(),guest=await guestContext.newPage(),errors=[];
  host.on('pageerror',e=>errors.push(e.message));guest.on('pageerror',e=>errors.push(e.message));
  try {
    const created=await (await hostContext.request.post(base+'/api/events',{data:{title:'Friendsgiving at Mina’s',date:'2035-11-21T18:00:00Z',location:'Mina’s flat, 3rd floor',hostName:'Mina',slots:{main:3,side:3,salad:2,dessert:2,drinks:2}}})).json();
    await host.setViewportSize({width:1440,height:900});
    // A fresh context exercises the actual private-link exchange.
    await hostContext.clearCookies(); await host.goto(base+created.hostPath);
    await expect(host).toHaveURL(base+'/events/'+created.event.id);
    await expect(host.getByText('Live · 1 here')).toBeVisible();
    await expect(host.getByText('0 of 12 claimed')).toBeVisible();
    await expect(host.getByRole('button',{name:/Claim open/})).toHaveCount(12);
    await expect(host.getByRole('button',{name:'Host settings'})).toHaveCount(0);
    await guest.goto(base+created.invitePath); await guest.getByLabel('Your name').fill('Priya');
    await guest.getByRole('button',{name:'Vegan',exact:true}).click();
    await guest.getByRole('button',{name:'Join the board'}).click();
    await expect(guest.getByText('Live · 2 here')).toBeVisible();
    await expect(host.getByText('Priya',{exact:true})).toBeVisible();
    await expect(host.getByText('Live · 2 here')).toBeVisible();
    const participants=db.prepare('SELECT id,name FROM participants WHERE eventId=?').all(created.event.id);
    const priya=participants.find(p=>p.name==='Priya').id;
    const slots=db.prepare('SELECT id FROM slots WHERE eventId=? ORDER BY rowid').all(created.event.id);
    const insert=db.prepare('INSERT INTO claims VALUES (?,?,?,?)');
    insert.run(slots[0].id,priya,'Roasted aubergines','["Vegan","Gluten-free"]');
    await expect(host.getByText('Roasted aubergines',{exact:true})).toBeVisible({timeout:1000});
    await expect(guest.locator('.slot.mine')).toContainText('Roasted aubergines');
    await expect(host.getByText('1 of 12 claimed')).toBeVisible();
    await host.screenshot({path:'test-results/board-desktop.png',fullPage:true});
    await guest.setViewportSize({width:390,height:844});
    await guest.screenshot({path:'test-results/board-mobile.png',fullPage:true});
    expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(guest.getByText('Priya (you)')).toBeVisible();
    await guest.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await guest.screenshot({path:'test-results/board-dark.png',fullPage:true});
    await guestContext.setOffline(true);
    await expect(guest.getByText('Connection lost. Reconnecting…')).toBeVisible({timeout:4000});
    await expect(guest.locator('.availability').first()).toHaveText('Paused');
    await guest.screenshot({path:'test-results/board-offline.png',fullPage:true});
    db.prepare('DELETE FROM claims WHERE slotId=?').run(slots[0].id);
    insert.run(slots[3].id,priya,'Garlic green beans','["Vegan"]');
    await expect(host.getByText('Garlic green beans',{exact:true})).toBeVisible();
    await guestContext.setOffline(false);
    await expect(guest.getByText('Garlic green beans',{exact:true})).toBeVisible({timeout:15000});
    await expect(guest.getByText('Roasted aubergines',{exact:true})).toHaveCount(0);
    await expect(guest.getByText('Connection lost. Reconnecting…')).toBeHidden();
    await guestContext.setOffline(true);
    await expect(guest.getByText('Connection lost. Reconnecting…')).toBeVisible({timeout:4000});
    for(let i=0;i<502;i++) db.prepare('UPDATE events SET title=? WHERE id=?').run('Catch-up dinner '+i,created.event.id);
    await guestContext.setOffline(false);
    await expect(guest.getByRole('heading',{name:'Catch-up dinner 501'})).toBeVisible({timeout:15000});
    await expect(guest.getByText('Live · 2 here')).toBeVisible();
    await guest.getByRole('link',{name:'Dishpatch home'}).click();
    await expect(host.getByText('Live · 1 here')).toBeVisible();
    await expect(guest.locator('.conn')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await hostContext.close(); await guestContext.close(); db.close();
    await new Promise(r=>server.close(r)); rmSync(dir,{recursive:true,force:true});
  }
});

test('board snapshot retries and unauthorized boards reveal no data',async({page})=>{
  await page.route('**/api/events/retry',route=>route.fulfill({status:503,json:{message:'Unavailable'}}),{times:1});
  await page.goto('/events/retry');
  await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByRole('heading',{name:'Nothing on this plate'})).toBeVisible();
  await expect(page.locator('.conn')).toHaveCount(0);
});
