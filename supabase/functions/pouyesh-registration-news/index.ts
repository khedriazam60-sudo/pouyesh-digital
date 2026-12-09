import { createClient } from "npm:@supabase/supabase-js@2";
const channels=[
 {name:"سازمان سنجش آموزش کشور",url:"https://ble.ir/s/prnoetir"},
 {name:"مرکز آزمون جهاد دانشگاهی",url:"https://ble.ir/s/hrtcir"}
];
const rssSources=[
 {name:"خبرگزاری ایسنا",url:"https://www.isna.ir/rss"},
 {name:"خبرگزاری مهر",url:"https://www.mehrnews.com/rss"},
 {name:"خبرگزاری خبرآنلاین",url:"https://www.khabaronline.ir/rss"},
 {name:"خبرگزاری ایرنا",url:"https://www.irna.ir/rss"},
 {name:"باشگاه خبرنگاران جوان",url:"https://www.yjc.ir/fa/rss/allnews"},
 {name:"تابناک",url:"https://www.tabnak.ir/fa/rss/allnews"},
 {name:"عصر ایران",url:"https://www.asriran.com/fa/rss/allnews"}
];
const rssHosts=new Set(["isna.ir","www.isna.ir","mehrnews.com","www.mehrnews.com","khabaronline.ir","www.khabaronline.ir","irna.ir","www.irna.ir","yjc.ir","www.yjc.ir","tabnak.ir","www.tabnak.ir","asriran.com","www.asriran.com"]);
const newsTerms=["استخدام","آزمون استخدامی","ثبت نام آزمون","ثبت‌نام آزمون","مناقصه","مزایده","خرید دولتی","مالیات","تأمین اجتماعی","تامین اجتماعی","حق بیمه","درگاه ملی مجوزها","پروانه کسب","ثبت شرکت","ثبت نام دانشگاه","ثبت‌نام دانشگاه","پذیرش دانشجو","انتخاب رشته","کنکور","آزمون سراسری","ثبت نام مدارس","ثبت‌نام مدارس","آموزش و پرورش","یارانه","کالابرگ","تسهیلات بانکی","وام مسکن","وام","دهک درآمدی","کمک معیشتی","تعویض پلاک","سامانه سخا","سخا","شماره گذاری","املاک و اسکان","خودنویس","نهضت ملی مسکن","کارت ملی","گذرنامه","سربازی","کارت سوخت","فراخوان","سازمان سنجش","sanjesh.org","آزمون کارشناسی ارشد","آزمون دکتری","کارت ورود به جلسه","اعلام نتایج","نتایج آزمون","دفترچه آزمون","دانشجو معلم","دانشجومعلم","المپیاد دانشجویی","پذیرش بدون آزمون"];

const trusted=["sanjesh.org","hrtc.ir","medu.gov.ir","mojavez.ir","mrud.ir","cbi.ir","irantvto.ir","my.medu.ir","ve.cbi.ir","khodnevis.mrud.ir","medus.hrtc.ir","medusj.hrtc.ir"];
const terms=["ثبت نام","ثبت‌نام","نام نویسی","نام‌نویسی","تمدید مهلت","آغاز ثبت","شروع ثبت","پایان ثبت","لینک ثبت","مهلت ثبت"];
const decode=(s:string)=>s.replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));
const plain=(s:string)=>decode(s.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/https?:\/\/\S+/g," ").replace(/@[\w]+/g," ").replace(/\s+/g," ")).trim();
const xmlTag=(xml:string,tag:string)=>{
 const lower=xml.toLowerCase();const start=lower.indexOf("<"+tag.toLowerCase());
 if(start<0)return "";
 const contentStart=lower.indexOf(">",start)+1;const end=lower.indexOf("</"+tag.toLowerCase()+">",contentStart);
 if(end<0)return "";
 return decode(xml.slice(contentStart,end).replaceAll("<![CDATA[","").replaceAll("]]>","")).trim();
};
const newsCategory=(text:string)=>{
 const t=text.replace(/ي/g,"ی").replace(/ك/g,"ک");
 if(/سازمان سنجش|sanjesh\.org|آزمون کارشناسی ارشد|آزمون دکتری|آزمون سراسری|دانشجو.?معلم|المپیاد دانشجویی|کارت ورود به جلسه|اعلام نتایج/.test(t))return "اخبار سازمان سنجش";
 if(/مناقصه|مزایده|تدارکات|خرید دولتی/.test(t))return "مناقصات و مزایدات";
 if(/مالیات|مودیان|صورتحساب|ارزش افزوده/.test(t))return "مالیات";
 if(/تأمین اجتماعی|تامین اجتماعی|حق بیمه|بیمه‌شدگان/.test(t))return "تأمین اجتماعی";
 if(/استخدام|آزمون استخدامی|جذب نیرو|کنکور|آزمون سراسری/.test(t))return "استخدام و آزمون";
 if(/درگاه ملی مجوزها|پروانه کسب|ثبت شرکت|مجوز کسب و کار|صدور مجوز کسب/.test(t))return "مجوزها و کسب‌وکار";
 if(/ثبت نام دانشگاه|ثبت‌نام دانشگاه|پذیرش دانشجو|انتخاب رشته|کنکور|آزمون سراسری|ثبت نام مدارس|ثبت‌نام مدارس|آموزش و پرورش/.test(t))return "آموزش و دانشجویی";
 if(/یارانه|کالابرگ|تسهیلات بانکی|وام مسکن|وام|دهک درآمدی|کمک معیشتی|سبد کالا/.test(t))return "یارانه و تسهیلات";
 if(/تعویض پلاک|سامانه سخا|سخا|شماره گذاری|ثبت نام خودرو/.test(t))return "خدمات خودرو";
 if(/املاک و اسکان|خودنویس|نهضت ملی مسکن|ثبت نام مسکن|وام مسکن/.test(t))return "مسکن و املاک";
 if(/کارت ملی|گذرنامه|سربازی|کارت سوخت|خدمات دولتی|سامانه خدمات دولت/.test(t))return "خدمات دولتی و اداری";
 return "اطلاعیه عمومی";
};

const expired=(s:string)=>{
 const t=s.replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/ماه/g,"");
 const months:Record<string,number>={"فروردین":1,"اردیبهشت":2,"خرداد":3,"تیر":4,"مرداد":5,"شهریور":6,"مهر":7,"آبان":8,"آذر":9,"دی":10,"بهمن":11,"اسفند":12};
 const words:Record<string,number>={"اول":1,"یکم":1,"دوم":2,"سوم":3,"چهارم":4,"پنجم":5,"ششم":6,"هفتم":7,"هشتم":8,"نهم":9,"دهم":10,"یازدهم":11,"دوازدهم":12,"سیزدهم":13,"چهاردهم":14,"پانزدهم":15,"شانزدهم":16,"هفدهم":17,"هجدهم":18,"نوزدهم":19,"بیستم":20};
 const re=/(?:تا|مهلت|آخرین مهلت)[^۰-۹0-9]{0,20}(\d{1,2}|اول|یکم|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم|سیزدهم|چهاردهم|پانزدهم|شانزدهم|هفدهم|هجدهم|نوزدهم|بیستم)\s+(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)(?:\s+(14\d{2}))?/g;
 let m:RegExpExecArray|null;let d:any=null;while((m=re.exec(t))!==null){d={day:Number(m[1])||words[m[1]],month:months[m[2]],year:Number(m[3]||1405)}}
 if(!d)return false;return d.year<1405||(d.year===1405&&(d.month<9||(d.month===9&&d.day<17)));
};

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return Response.json({error:"POST required"},{status:405});
 const url=Deno.env.get("SUPABASE_URL");const secrets=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");const key=secrets.default||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return Response.json({error:"Backend credentials unavailable"},{status:500});
 const db=createClient(url,key,{auth:{persistSession:false}});const found:any[]=[];const failures:string[]=[];const stats:any[]=[];
 for(const channel of channels){try{
  const res=await fetch(channel.url,{headers:{"user-agent":"Mozilla/5.0 PouyeshBot/2.1","accept":"text/html"},signal:AbortSignal.timeout(18000)});
  if(!res.ok){failures.push(channel.name+": HTTP "+res.status);continue;}
  const html=await res.text();let scanned=0,accepted=0;
  for(const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
   let target:URL;try{target=new URL(decode(match[1]),channel.url)}catch{continue}
   if(target.protocol!=="https:"||!trusted.some(d=>target.hostname===d||target.hostname.endsWith("."+d)))continue;
   if(channel.name.includes("سنجش")&&target.pathname.toLowerCase().includes("staging"))continue;
   if(target.pathname==="/"||target.pathname.length<5)continue;
   scanned++;
   const pos=match.index||0;const context=plain(html.slice(Math.max(0,pos-1600),pos));
   const pieces=context.split(/[.!؟\n؛]+/).map(x=>x.trim()).filter(x=>x.length>25);
   const channelTerms=channel.name.includes("سنجش")?terms.concat(["آزمون","کنکور","نتایج","کارت ورود به جلسه","دفترچه","انتخاب رشته","مصاحبه","پذیرش","دانشجو معلم","المپیاد"]):terms;
   const candidate=pieces.filter(x=>channelTerms.some(t=>x.includes(t))).sort((a,b)=>b.length-a.length)[0];
   if(!candidate||expired(candidate))continue;
   const hit=Math.max(...channelTerms.map(t=>candidate.lastIndexOf(t)));
   const title=candidate.slice(Math.max(0,hit-85),hit+135).replace(/[|•]+/g," ").trim();
   if(title.length<25||title.length>220)continue;
   found.push({title,summary:"اطلاعیه مرتبط با ثبت‌نام از کانال اطلاع‌رسانی رسمی شناسایی شده است. پیش از اقدام، مهلت و شرایط را در صفحه رسمی بررسی کنید.",source_name:channel.name,source_url:channel.url,registration_url:target.toString(),published_at:new Date().toISOString(),expires_at:new Date(Date.now()+30*86400000).toISOString(),category:channel.name.includes("سنجش")?"اخبار سازمان سنجش":"استخدام و آزمون",status:"خبر تازه",review_required:false,is_active:true});
   accepted++;
  }
  stats.push({channel:channel.name,htmlBytes:html.length,officialDeepLinks:scanned,relevant:accepted});
 }catch(e){failures.push(channel.name+": "+(e instanceof Error?e.message:"fetch failed"))}}
 for(const source of rssSources){try{
  const res=await fetch(source.url,{headers:{"user-agent":"Mozilla/5.0 PouyeshNewsBot/1.0","accept":"application/rss+xml,application/atom+xml,application/xml,text/xml,*/*"},signal:AbortSignal.timeout(12000)});
  if(!res.ok){failures.push(source.name+": RSS HTTP "+res.status);continue}
  const xml=await res.text();const entries:string[]=[];let cursor=0;
  while(true){const start=xml.indexOf("<item",cursor);if(start<0)break;const bodyStart=xml.indexOf(">",start)+1;const end=xml.indexOf("</item>",bodyStart);if(bodyStart<=0||end<0)break;entries.push(xml.slice(bodyStart,end));cursor=end+7;}
  let accepted=0;
  for(const item of entries){
   const title=plain(xmlTag(item,"title"));
   const link=xmlTag(item,"link").trim();
   const summary=plain(xmlTag(item,"description")).slice(0,320);
   const rawDate=xmlTag(item,"pubDate")||xmlTag(item,"published")||xmlTag(item,"updated");
   if(!title||title.length<12||title.length>220||!link||!rawDate)continue;
   let target:URL;try{target=new URL(link)}catch{continue}
   if(target.protocol!=="https:"||!rssHosts.has(target.hostname))continue;
   const published=new Date(rawDate);
   if(!Number.isFinite(published.getTime())||published.getTime()<Date.now()-30*86400000||published.getTime()>Date.now()+12*3600000)continue;
   const combined=title+" "+summary;
   if(!newsTerms.some(term=>(title+" "+summary).includes(term)))continue;
   const category=newsCategory(combined);
   if(category==="اطلاعیه عمومی")continue;
   if(category==="مناقصات و مزایدات"&&!/(شیراز|استان فارس|فارس)/.test(combined))continue;
   if(/تعطیلی مدارس/.test(title)&&!/(شیراز|استان فارس|فارس)/.test(combined))continue;
   found.push({
    title,summary,source_name:source.name,source_url:source.url,registration_url:target.toString(),
    published_at:published.toISOString(),expires_at:new Date(published.getTime()+30*86400000).toISOString(),
    category,status:"خبر تازه",review_required:false,is_active:true
   });
   accepted++;
  }
  stats.push({channel:source.name,rssEntries:entries.length,relevant:accepted});
 }catch(e){failures.push(source.name+": "+(e instanceof Error?e.message:"RSS fetch failed"))}}
 const unique=[...new Map(found.map(x=>[x.registration_url,x])).values()].slice(0,40);
 let inserted=0;const writeErrors:string[]=[];
 const rssNames=rssSources.map(x=>x.name);
 const {data:oldNews,error:oldNewsError}=await db.from("pouyesh_announcements").select("id").in("source_name",rssNames).eq("status","خبر تازه");
 if(oldNewsError)writeErrors.push("old news lookup: "+oldNewsError.message);
 const oldIds=(oldNews||[]).map(x=>x.id);
 if(oldIds.length){
  const {error:deactivateError}=await db.from("pouyesh_announcements").update({is_active:false}).in("id",oldIds);
  if(deactivateError)writeErrors.push("deactivate old news: "+deactivateError.message);
  const {error:skipError}=await db.from("pouyesh_bale_outbox").update({status:"skipped",last_error:"Removed by relevance filter",updated_at:new Date().toISOString()}).eq("status","pending").in("announcement_id",oldIds);
  if(skipError)writeErrors.push("skip old Bale queue: "+skipError.message);
 }
 for(const item of unique){const {error}=await db.from("pouyesh_announcements").upsert(item,{onConflict:"registration_url"});if(error)writeErrors.push(error.message);else inserted++}
 const urls=unique.map(x=>x.registration_url);let queued=0;
 for(let i=0;i<urls.length;i+=4){
  const chunk=urls.slice(i,i+4);
  const {data:stored,error:lookupError}=await db.from("pouyesh_announcements").select("id").in("registration_url",chunk);
  if(lookupError){writeErrors.push("announcement lookup: "+lookupError.message);continue}
  if(stored?.length){
   const ids=stored.map(x=>x.id);
   const {data:existingQueue,error:queueReadError}=await db.from("pouyesh_bale_outbox").select("announcement_id,status").in("announcement_id",ids);
   if(queueReadError){writeErrors.push("Bale queue lookup: "+queueReadError.message);continue}
   const sentIds=new Set((existingQueue||[]).filter(x=>x.status==="sent").map(x=>x.announcement_id));
   const toQueue=ids.filter(id=>!sentIds.has(id));
   if(toQueue.length){
    const {data:queueData,error:queueError}=await db.from("pouyesh_bale_outbox").upsert(toQueue.map(id=>({announcement_id:id,status:"pending",last_error:null})),{onConflict:"announcement_id"}).select("id");
    if(queueError)writeErrors.push("Bale queue: "+queueError.message);else queued+=queueData?.length||0;
   }
  }
 }
 let publisherResult:any=null;
 if(queued>0){
  try{
   const internalKey= Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || key;
   const response=await fetch(url+"/functions/v1/pouyesh-bale-publisher",{
    method:"POST",
    headers:{"Content-Type":"application/json","apikey":internalKey,"Authorization":"Bearer "+internalKey,"x-internal-service-key":internalKey},
    body:"{}",
    signal:AbortSignal.timeout(25000)
   });
   const data=await response.json().catch(()=>({}));
   publisherResult={status:response.status,...data};
  }catch(e){publisherResult={error:e instanceof Error?e.message:"publisher invocation failed"}}
 }
 const {error:expire}=await db.from("pouyesh_announcements").update({is_active:false}).lt("published_at",new Date(Date.now()-45*86400000).toISOString());
 const {error:expireByTtl}=await db.from("pouyesh_announcements").update({is_active:false}).lt("expires_at",new Date().toISOString());
 return Response.json({ok:true,channels:channels.length,rssSources:rssSources.length,matched:unique.length,inserted,queued,publisherResult,writeErrors,failures,stats,expiryError:expire?.message||expireByTtl?.message||null});
});