import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const json = (v: unknown, status=200) => new Response(JSON.stringify(v), {status,headers:{"content-type":"application/json"}});
const SITE="https://pouyesh-digital.gerdoo.app/", CHANNEL="https://ble.ir/cafenetpouyesh";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST") return json({ok:true,service:"pouyesh-bale-webhook"});
 const secret=Deno.env.get("BALE_WEBHOOK_SECRET");
 if(!secret || new URL(req.url).searchParams.get("key")!==secret) return json({error:"unauthorized"},401);
 const token=Deno.env.get("BALE_BOT_TOKEN"), base=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!base||!key) return json({error:"not_configured"},500);
 const u=await req.json().catch(()=>({})), m=u.message??u.edited_message, cb=u.callback_query, chat=m?.chat??cb?.message?.chat;
 if(!chat?.id || (chat.type && chat.type!=="private")) return json({ok:true});
 const call=async(method:string,body:Record<string,unknown>)=>{const r=await fetch("https://tapi.bale.ai/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return await r.json().catch(()=>({}));};
 if(cb?.id) await call("answerCallbackQuery",{callback_query_id:cb.id});
 const menu={inline_keyboard:[
 [{text:"📢 آخرین اطلاعیه‌ها",callback_data:"announcements"}],
 [{text:"📍 مناقصات و مزایدات شیراز و فارس",callback_data:"tenders"}],
 [{text:"🧾 خدمات کافی‌نت",callback_data:"services"}],
 [{text:"🌐 سایت",url:SITE},{text:"📣 کانال بله",url:CHANNEL}]
 ]};
 const send=(text:string)=>call("sendMessage",{chat_id:chat.id,text,reply_markup:menu});
 const action=cb?.data??(m?.text??"").trim();
 if(action==="/myid"){await call("sendMessage",{chat_id:chat.id,text:"شناسه عددی حساب بله شما:\n"+String(chat.id)+"\nاین شناسه را فقط برای فعال‌سازی دسترسی مدیر پویش به مدیر اصلی اعلام کنید."});return json({ok:true});}
 if(["/start","/menu","/help","menu"].includes(action)){await send("به ربات کافی‌نت پویش خوش آمدید. از منوی زیر انتخاب کنید.");return json({ok:true});}
 if(action==="services"){await send("🧾 خدمات کافی‌نت پویش\nثبت‌نام و پیگیری سامانه‌های دولتی، امور مالیاتی و تأمین اجتماعی، خدمات اینترنتی و پیگیری مناقصه، خرید و مزایده.\nثبت درخواست: "+SITE);return json({ok:true});}
 if(action==="announcements"||action==="tenders"){
  const url=new URL("/rest/v1/pouyesh_announcements",base);
  url.searchParams.set("select","*");url.searchParams.set("is_active","eq.true");url.searchParams.set("review_required","eq.false");url.searchParams.set("order","created_at.desc");url.searchParams.set("limit","30");
  const resp=await fetch(url,{headers:{apikey:key,authorization:"Bearer "+key}});
  if(!resp.ok){await send("دریافت اطلاعیه‌ها موقتاً ممکن نیست. بعداً دوباره تلاش کنید.");return json({ok:true,db_status:resp.status});}
  const rows=await resp.json(), isTender=(x:any)=>/مناقصه|مزایده|خرید|استعلام/.test([x.title,x.summary,x.category,x.type].join(" ")), fars=(x:any)=>/شیراز|استان فارس|فارس/.test([x.title,x.summary,x.location,x.region].join(" "));
  const items=(rows??[]).filter((x:any)=>action==="tenders"?isTender(x)&&fars(x):!isTender(x)).slice(0,7);
  if(!items.length){await send(action==="tenders"?"فعلاً مورد تأییدشده‌ای با اشاره صریح به شیراز یا استان فارس ثبت نشده است.":"فعلاً اطلاعیه عمومی تأییدشده‌ای برای نمایش نداریم.");return json({ok:true,count:0});}
  const body=items.map((x:any,i)=>{const clean=(v:any)=>String(v??"").replace(/[<>]/g,"");const link=x.url??x.link??x.source_url;return (i+1)+". "+clean(x.title||"بدون عنوان")+(x.summary?"\n"+clean(x.summary).slice(0,220):"")+(link?"\n"+link:"");}).join("\n\n");
  await send((action==="tenders"?"📍 فرصت‌های شیراز و فارس\n\n":"📢 آخرین اطلاعیه‌ها\n\n")+body);return json({ok:true,count:items.length});
 }
 await send("برای شروع /start را بزنید یا از منوی زیر انتخاب کنید.");return json({ok:true});
});