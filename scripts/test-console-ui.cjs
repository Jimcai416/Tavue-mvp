const { chromium }=require("playwright-core");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{
    for(const width of [320,360,390,768,1024,1280]){
      const page=await browser.newPage({viewport:{width,height:860}});
      page.setDefaultTimeout(5000);
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.goto(pathToFileURL("Tavue-Console.html").href);
      const click=s=>page.locator(s).first().click();
      const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Horizontal overflow at "+width);
      await page.waitForSelector(".chart");await fits();
      const alignment=async()=>{
        const positions=await page.evaluate(()=>{
          const rect=el=>el.getBoundingClientRect();
          const cards=Array.from(document.querySelectorAll(".stat"),el=>{
            const c=rect(el),label=rect(el.querySelector(".row span")),value=rect(el.querySelector("strong"));
            return [c.height,label.top-c.top,value.top-c.top,label.right<=c.right+1&&value.right<=c.right+1];
          });
          const heads=Array.from(document.querySelectorAll(".split"),pair=>Array.from(pair.querySelectorAll("h2"),el=>rect(el).top-rect(el.closest("section")).top));
          return {cards,heads};
        });
        const {cards,heads}=positions;
        assert.equal(cards.length,4);
        const close=values=>Math.max(...values)-Math.min(...values)<1;
        assert.ok([0,1,2].every(i=>close(cards.map(c=>c[i])))&&cards.every(c=>c[3]),JSON.stringify({width,cards}));
        if(width>720)assert.ok(heads.every(close),JSON.stringify({width,heads}));
      };
      await alignment();
      await click("#language");await page.waitForSelector(".chart");
      await fits();await alignment();
      assert.equal(await page.locator("h1").textContent(),"Overview");
      assert.equal(await page.locator("#language").textContent(),"中文");
      assert.deepEqual((await page.locator("body").innerText()).match(/[一-鿿]+/gu),["中文"]);
      await page.reload();await page.waitForSelector(".chart");
      assert.equal(await page.locator("html").getAttribute("lang"),"en");
      await click('nav [data-go="users"]');await click("[data-user]");
      await page.getByText("Enable unlimited access",{exact:true}).waitFor();
      await fits();await click("#close");
      await click('nav [data-go="team"]');await click("#invite");
      await page.getByText("Create invite",{exact:true}).waitFor();await click("#close");
      await click('nav [data-go="photos"]');await click(".thumb");
      await page.getByText("Approve",{exact:true}).waitFor();await click("#close");
      await click("#language");await page.waitForSelector(".thumb");
      assert.equal(await page.locator("h1").textContent(),"图片审核");
      await click('nav [data-go="home"]');await page.waitForSelector(".chart");
      console.log("REPORT check aligned bilingual cards and panels",width);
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
