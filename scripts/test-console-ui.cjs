const { chromium }=require("playwright-core");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{
    for(const width of [360,390,1280]){
      const page=await browser.newPage({viewport:{width,height:860}});
      page.setDefaultTimeout(5000);
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.goto(pathToFileURL("Tavue-Console.html").href);
      const click=s=>page.locator(s).first().click();
      const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Horizontal overflow at "+width);
      await page.waitForSelector(".chart");await fits();
      assert.equal(await page.locator('.appleNumbers strong').first().textContent(),"42");
      await click(".apple summary");await fits();
      assert.equal(await page.locator(".daily b").last().textContent(),"10");
      await click('[data-days="30"]');
      await page.selectOption("select","android");
      await page.waitForSelector(".chart");await fits();
      await click('nav [data-go="users"]');await fits();
      await page.fill(".search input","alex");await click(".search button");
      assert.equal(await page.locator("[data-user]").count(),1);
      await click("[data-user]");
      await page.fill('[name="reason"]','support <b>test</b>');
      await click("#grant button");await click("#confirm");
      await page.getByText("已赠送 5 次 Fast Scan").waitFor();
      await click("[data-user]");await page.getByText("support <b>test</b>",{exact:true}).waitFor();
      assert.equal(await page.locator(".reason b").count(),0);
      assert.equal(await page.locator(".balances strong").nth(1).textContent(),"5");
      await click("#unlimited");await page.fill('#access input','tester');await click("#access button");
      await page.getByText("已开通无限快扫").waitFor();
      await click("[data-user]");await page.getByText("取消无限快扫",{exact:true}).waitFor();
      await click("#unlimited");await page.fill('#access input','done');await click("#access button");
      await page.getByText("已取消无限快扫").waitFor();
      await click('nav [data-go="team"]');await fits();
      await click("#invite");await page.fill("#member input[type=email]","helper@example.test");
      await click("#member button");await page.waitForSelector("#joinCode");await fits();
      await click("#close");
      await click("[data-member]");page.once("dialog",d=>d.accept());await click("#remove");
      await page.waitForSelector("[data-member]",{state:"detached"});
      await click('nav [data-go="photos"]');await fits();
      await click(".thumb");await click('[data-decision="approved"]');
      await click('[data-status="approved"]');assert.equal(await page.locator("article").count(),2);
      assert.deepEqual(errors,[]);
      console.log("REPORT check UI",width);await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
