import json,math,urllib.parse as U,re
from tags import tags
from booking import TABELOG, book
P=json.load(open('data/places-source.json'));PH=json.load(open('data/photos.json'));TEL=json.load(open('data/phones.json'))
groups={}
def ko(u):
    return 'https://translate.google.com/translate?sl=ja&tl=ko&u='+U.quote(u,safe='')
def tm(t):
    m=re.search(r'(\d+):(\d\d)',t);return '&t=%ds'%(int(m[1])*60+int(m[2])) if m and int(m[1])*60+int(m[2]) else ''
def photo(p):
    for t,u,g in p['l']:
        if 'tabelog.com/tokyo/' in u:return u.replace('tabelog.com/tokyo/','tabelog.com/kr/tokyo/')+'dtlphotolst/smp2/'
    return ''
out=[];used=[]
for i,p in enumerate(P):
    if p.get('gone'):continue  # 문을 닫은 곳. 번호가 밀리지 않게 원본에는 남겨 둔다
    la,lo=p['ll'];n=0
    while any(math.hypot((la-a)*111000,(lo-b)*90300)<13 for a,b in used):
        n+=1;an=n*2.4;r=9+n*3.2;la=p['ll'][0]+r*math.sin(an)/111000;lo=p['ll'][1]+r*math.cos(an)/90300
    used.append((la,lo))
    L=[]
    for t,u,g in p['l']:
        if 'tabelog.com/tokyo/' in u:
            u=u+'dtlrvwlst/';L.append(['ko',t,u.replace('tabelog.com/tokyo/','tabelog.com/kr/tokyo/'),u])
        elif 'tripadvisor' in u:
            k=re.sub(r'www\.tripadvisor\.(com|co\.uk|jp)','www.tripadvisor.co.kr',u);L.append(['ko',t,k,u])
        elif g=='ko':L.append(['ko',t,u,''])
        elif 'sauna-ikitai' in u or 'lemon8' in u:L.append(['ja',t,'',u])
        else:L.append(['ko',t,ko(u),u])
    pid='p%03d'%(p.get('pid') or i+1);bk=book(pid) or p.get('bk')
    out.append(dict(id=pid,c=p['c'],k=p['k'],j=p['j'],w=p['w'],tg=tags(p),s=p['s'],n=p['n'],src=p['src'],p=p['p'],h=p['h'],kid=p['kid'],r=[list(x)+['']*(5-len(x)) if len(x)>3 else list(x) for x in p['r']],gs=p.get('gs',0),gn=p.get('gn',0),hot=p.get('hot',0),o=p['note'],a=p['a'],g=[round(la,5),round(lo,5)],l=L,v=[[u+tm(t),{'ko':'한국어','ja':'일본어','en':'영어'}[g],t,d] for u,g,t,d in p.get('v',[])],i=PH.get(p['k'],[]),f=photo(p),**({'bk':bk} if bk else {}),**({'tb':TABELOG[pid]} if pid in TABELOG else {}),**({'tel':TEL[pid]} if pid in TEL else {}),**({'ev':p['ev']} if p.get('ev') else {})))
open('app/places.json','w').write('[\n'+',\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in out)+'\n]\n')
print(len(out),sum(len(x['r']) for x in out),sum(len(x['l']) for x in out))
import spots;spots.main()
