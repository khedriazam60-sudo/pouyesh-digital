import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{"content-type":"application/json"}});
const SITE="https://pouyesh-digital.gerdoo.app/", CHANNEL="https://ble.ir/cafenetpouyesh";
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST") return json({ok:true,service:"pouyesh-bale-webhook"});
 const secret=Deno.env.get("BALE_WEBHOOK_SECRET");
 if(!secret||new URL(req.url).searchParams.get("key")!==secret) return json({error:"unauthorized"},401);
 const token=Deno.env.get("BALE_BOT_TOKEN"),base=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!base||!key) return json({error:"not_configured"},500);
 const u=await req.json().catch(()=>({})),m=u.message??u.edited_message,cb=u.callback_query,chat=m?.chat??cb?.message?.chat;
 if(!chat?.id||(chat.type&&chat.type!=="private")) return json({ok:true});
 const call=async(method:string,body:Record<string,unknown>)=>{const r=await fetch("https://tapi.bale.ai/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return await r.json().catch(()=>({}));};
 const send=(text:string,reply_markup?:unknown)=>call("sendMessage",{chat_id:chat.id,text,...(reply_markup?{reply_markup}:{})});
 const headers={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
 const rest=async(path:string,init:RequestInit={})=>fetch(base+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers??{})}});
 const storageSign=async(bucket:string,path:string)=>{const safe=path.split("/").map(encodeURIComponent).join("/");const r=await fetch(base+"/storage/v1/object/sign/"+encodeURIComponent(bucket)+"/"+safe,{method:"POST",headers,body:JSON.stringify({expiresIn:900})});const d=await r.json().catch(()=>({}));return r.ok?(base+"/storage/v1"+(d.signedURL??d.signedUrl??"")):null;};
 if(cb?.id) await call("answerCallbackQuery",{callback_query_id:cb.id});
 const menu={inline_keyboard:[[{text:"📢 آخرین اطلاعیه‌ها",callback_data:"announcements"}],[{text:"📍 مناقصات و مزایدات شیراز و فارس",callback_data:"tenders"}],[{text:"🧾 خدمات کافی‌نت",callback_data:"services"}],[{text:"🌐 سایت",url:SITE},{text:"📣 کانال بله",url:CHANNEL}]]};
 const action=cb?.data??(m?.text??"").trim();
 if(action==="/myid"){await send("شناسه عددی حساب بله شما:\n"+String(chat.id)+"\nاین شناسه را برای فعال‌سازی امن مدیریت به مدیر اصلی اعلام کنید.");return json({ok:true});}
 // Admin authorization is always checked server-side against the private allowlist.
 const ar=await rest("pouyesh_bale_admins?select=chat_id,role&chat_id=eq."+encodeURIComponent(String(chat.id))+"&is_active=eq.true");
 const admins=ar.ok?await ar.json().catch(()=>[]):[];
 const isAdmin=Array.isArray(admins)&&admins.length>0;
 if(action==="/admin"||action==="adm:list"){
  if(!isAdmin){await send("⛔ دسترسی مدیریت برای این حساب فعال نیست.");return json({ok:true});}
  const r=await rest("pouyesh_orders?select=id,order_number,customer_name,phone,product_title,amount_toman,payment_status,receipt_path,created_at&payment_status=eq.pending&order=created_at.asc&limit=15");
  const rows=r.ok?await r.json().catch(()=>[]):[];
  if(!rows.length){await send("📭 سفارش در انتظار بررسی وجود ندارد.");return json({ok:true});}
  for(const o of rows){const kb={inline_keyboard:[[{text:"بررسی رسید / جزئیات",callback_data:"adm:order:"+o.id}]]};await send("🧾 سفارش "+o.order_number+"\n"+(o.customer_name??"")+" | "+(o.phone??"")+"\n"+(o.product_title??"")+"\nمبلغ: "+Number(o.amount_toman??0).toLocaleString("en-US")+" تومان\nرسید: "+(o.receipt_path?"بارگذاری شده":"ندارد"),kb);}
  return json({ok:true,count:rows.length});
 }
 if(action.startsWith("adm:")){
  if(!isAdmin){await send("⛔ دسترسی مدیریت ندارید.");return json({ok:true});}
  const parts=action.split(":"),verb=parts[1],id=parts[2];
  if(!id||!/^[0-9a-f-]{36}$/i.test(id)){await send("شناسه سفارش نامعتبر است.");return json({ok:true});}
  const q=await rest("pouyesh_orders?select=*&id=eq."+id+"&limit=1"),got=q.ok?await q.json().catch(()=>[]):[],o=got[0];
  if(!o){await send("سفارش پیدا نشد.");return json({ok:true});}
  if(verb==="order"){
   const receipt=o.receipt_path?await storageSign("pouyesh-payment-receipts",o.receipt_path):null;
   const kb={inline_keyboard:[[{text:"✅ تأیید پرداخت",callback_data:"adm:approve:"+id},{text:"❌ رد پرداخت",callback_data:"adm:reject:"+id}],[{text:"↻ فهرست سفارش‌ها",callback_data:"adm:list"}]]};
   await send("جزئیات سفارش "+o.order_number+"\nمشتری: "+(o.customer_name??"")+"\nتلفن: "+(o.phone??"")+"\nمحصول: "+(o.product_title??"")+"\nفرمت: "+(o.format??"")+"\nمبلغ: "+Number(o.amount_toman??0).toLocaleString("en-US")+" تومان\nوضعیت: "+o.payment_status+"\nکد پیگیری: "+(o.payment_reference??"ثبت نشده")+"\n"+(receipt?"لینک خصوصی رسید (۱۵ دقیقه):\n"+receipt:"رسید بارگذاری نشده است."),kb);
   return json({ok:true});
  }
  if(verb==="approve"){
   if(o.payment_status!=="pending"||!o.receipt_path){await send("تأیید ممکن نیست: سفارش باید در انتظار بررسی و دارای رسید باشد.");return json({ok:true});}
   const fr=await rest("pouyesh_product_files?select=storage_path,file_name&product_id=eq."+o.product_id+"&format=eq."+encodeURIComponent(o.format)+"&is_active=eq.true&limit=1"),files=fr.ok?await fr.json().catch(()=>[]):[],file=files[0];
   if(!file?.storage_path){await send("⛔ فایل فعال محصول پیدا نشد؛ پرداخت تأیید نشد تا مشتری بدون فایل نماند.");return json({ok:true});}
   const dr=await rest("pouyesh_orders?id=eq."+id+"&payment_status=eq.pending",{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({payment_status:"paid",admin_note:"پرداخت توسط مدیر بله تأیید شد."})});
   const changed=dr.ok?await dr.json().catch(()=>[]):[];
   if(!changed.length){await send("این سفارش قبلاً بررسی یا تغییر وضعیت داده شده است.");return json({ok:true});}
   const download=await storageSign("pouyesh-products",file.storage_path);
   await send("✅ پرداخت سفارش "+o.order_number+" تأیید شد.\n"+(download?"لینک دانلود خصوصی (۱۵ دقیقه):\n"+download:"وضعیت پرداخت ثبت شد، اما ساخت لینک دانلود ناموفق بود. بررسی فنی لازم است.")+"\nاین لینک را فقط برای خریدار همین سفارش ارسال کنید.");
   return json({ok:true,approved:true});
  }
  if(verb==="reject"){
   if(o.payment_status!=="pending"){await send("این سفارش دیگر در وضعیت انتظار نیست.");return json({ok:true});}
   const rr=await rest("pouyesh_orders?id=eq."+id+"&payment_status=eq.pending",{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({payment_status:"rejected",admin_note:"رسید توسط مدیر بله رد شد."})}),changed=rr.ok?await rr.json().catch(()=>[]):[];
   await send(changed.length?"❌ سفارش "+o.order_number+" رد شد. برای پیگیری با مشتری تماس بگیرید.":"وضعیت سفارش تغییر نکرد؛ احتمالاً قبلاً بررسی شده است.");
   return json({ok:true,rejected:!!changed.length});
  }
 }
 if(["/start","/menu","/help","menu"].includes(action)){await send("به ربات کافی‌نت پویش خوش آمدید. از منوی زیر انتخاب کنید.",menu);return json({ok:true});}
 if(action==="services"){await send("🧾 خدمات کافی‌نت پویش\nثبت‌نام و پیگیری سامانه‌های دولتی، امور مالیاتی و تأمین اجتماعی، خدمات اینترنتی و پیگیری مناقصه، خرید و مزایده.\nثبت درخواست: "+SITE,menu);return json({ok:true});}
 if(action==="announcements"||action==="tenders"){
  const url=new URL("/rest/v1/pouyesh_announcements",base);url.searchParams.set("select","*");url.searchParams.set("is_active","eq.true");url.searchParams.set("review_required","eq.false");url.searchParams.set("order","created_at.desc");url.searchParams.set("limit","30");
  const resp=await fetch(url,{headers:{apikey:key,authorization:"Bearer "+key}});
  if(!resp.ok){await send("دریافت اطلاعیه‌ها موقتاً ممکن نیست.",menu);return json({ok:true});}
  const rows=await resp.json(),isTender=(x:any)=>/مناقصه|مزایده|خرید|استعلام/.test([x.title,x.summary,x.category,x.type].join(" ")),fars=(x:any)=>/شیراز|استان فارس|فارس/.test([x.title,x.summary,x.location,x.region].join(" "));
  const items=(rows??[]).filter((x:any)=>action==="tenders"?isTender(x)&&fars(x):!isTender(x)).slice(0,7);
  if(!items.length){await send(action==="tenders"?"فعلاً مورد تأییدشده‌ای با اشاره صریح به شیراز یا استان فارس ثبت نشده است.":"فعلاً اطلاعیه عمومی تأییدشده‌ای برای نمایش نداریم.",menu);return json({ok:true,count:0});}
  const body=items.map((x:any,i)=>{const clean=(v:any)=>String(v??"").replace(/[<>]/g,""),link=x.url??x.link??x.source_url;return (i+1)+". "+clean(x.title||"بدون عنوان")+(x.summary?"\n"+clean(x.summary).slice(0,220):"")+(link?"\n"+link:"");}).join("\n\n");
  await send((action==="tenders"?"📍 فرصت‌های شیراز و فارس\n\n":"📢 آخرین اطلاعیه‌ها\n\n")+body,menu);return json({ok:true,count:items.length});
 }
 await send("برای شروع /start را بزنید یا از منوی زیر انتخاب کنید.",menu);return json({ok:true});
});