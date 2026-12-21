"""Public text token prices, USD per million. Network requests use constant URLs only."""
from decimal import Decimal
from pathlib import Path
from http.client import HTTPException
import json
import re
import sys
from urllib.request import build_opener, HTTPRedirectHandler, Request

SCRIPT_INTERFACE = "internal-module"
SCRIPT_INTERFACE_REASON = "Imported by pricing.py to read public token rate tables."

URLS = {
    'gpt': 'https://developers.openai.com/api/docs/pricing.md',
    'claude': 'https://platform.claude.com/docs/en/about-claude/pricing.md',
    'gemini': 'https://aistudio.google.com/docs/pricing.md',
    'glm': 'https://docs.z.ai/guides/overview/pricing.md',
    'deepseek': 'https://api-docs.deepseek.com/quick_start/pricing/',
    'composer': 'https://docs.grok.com/build/agents-window/models-and-pricing',
}

class FixedURL(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def fetch(vendor):
    req = Request(URLS[vendor], headers={'Accept':'text/markdown, text/html;q=0.9',
                                         'User-Agent':'AI-Wrapped/1.0'})
    with build_opener(FixedURL()).open(req, timeout=6) as response:
        raw = response.read(1500001)
        if len(raw)>1500000:
            raise ValueError('price response too large')
        return raw.decode('utf-8')

def dollars(cell):
    match = re.search(r'\$\s*(\d+(?:\.\d+)?)', cell)
    if match:
        n = Decimal(match[1])
        if 0 < n <= 1000:
            return n
    return None

def rows(html):
    for tr in re.findall(r'<tr\b[^>]*>(.*?)</tr>',html,re.S|re.I):
        yield [' '.join(re.sub('<[^>]*>', ' ', cell).split()) for cell in
               re.findall(r'<t[hd]\b[^>]*>(.*?)</t[hd]>',tr,re.S|re.I)]

def parse(vendor, body):
    result = {}
    def put(name, inp, out, hit, write=''):
        values = tuple(map(dollars,(inp,out,hit,write)))
        if (re.fullmatch(r'[a-z0-9.-]{3,70}',name) and all(values[:3])
                and values[2]<=values[0]<=values[1]):
            result.setdefault(name,values)
    if vendor=='gemini':
        for section in re.split(r'(?m)^## ',body):
            model = re.search(r'\{#(gemini-[\w.-]+)\}',section.split('\n')[0])
            if not model or re.search('tts|image|audio|live|transcribe|omni',model[1]):
                continue
            standard = section.partition('\nStandard\n')[2].partition('</table>')[0]
            if '1M tokens in USD' not in standard:
                continue
            data = {r[0].lower().split(' price')[0]:r[-1] for r in rows(standard) if len(r)>=3}
            put(model[1],*(data.get(k,'') for k in ('input','output','context caching')))
    elif vendor=='deepseek':
        names, prices = [], {}
        for r in rows(body):
            if r and r[0]=='MODEL':
                names=[s.split()[0] for s in r[1:]]
            if names and 'OFF-PEAK' in r:
                for label in ('CACHE HIT','CACHE MISS','OUTPUT TOKENS'):
                    if label in ' '.join(r):
                        prices[label]=r[-len(names):]
        if len(prices)==3:
            for i,name in enumerate(names):
                put(name,prices['CACHE MISS'][i],prices['OUTPUT TOKENS'][i],prices['CACHE HIT'][i])
    elif vendor=='composer':
        for m in re.finditer(r'(?mi)^\* Composer ([\d.]+) \([^)]+\): input (\$[\d.]+)/M, cache write [^,]+, cache read (\$[\d.]+)/M, output (\$[\d.]+)/M',body):
            put('composer-'+m[1],m[2],m[4],m[3])
    else:
        standard = False
        header = []
        for line in body.splitlines():
            if line.startswith('### '):
                standard = line.strip()=='### Standard pricing data'
            if not line.startswith('|'):
                header=[]
                continue
            r=[v.strip() for v in line.strip('| ').split('|')]
            if r[0] in ('Model','Category'):
                header=r
                continue
            if len(r)!=len(header) or len(r)<4:
                continue
            if vendor=='claude' and header[1:4]==['Base input tokens','5m cache writes','1h cache writes'] and len(r)==6:
                model=re.match(r'Claude (\w+) ([\d.]+)',r[0])
                if model:
                    put('claude-'+model[1].lower()+'-'+model[2],r[1],r[5],r[4],r[2])
            elif vendor=='glm' and header[:3]==['Model','Input','Cached Input'] and header[-1]=='Output':
                put(r[0].lower(),r[1],r[-1],r[2])
            elif vendor=='gpt':
                if standard and header[1:4] in (['Short context input','Short context output','Short context cached input'],['Input','Output','Cached input']):
                    put(r[0].split(' ')[0],r[1],r[2],r[3],r[4] if len(r)>4 else '')
                if r[0]=='Codex' and header[2:6]==['Input','Output','Cached input','30m write']:
                    put(r[1],r[2],r[3],r[4],r[5])
    return result

def normalize(model):
    name=str(model or '').lower().rsplit('/',1)[-1].removeprefix('antigravity-')
    name=re.sub(r'(-(?:tiered|low|medium|high|xhigh|thinking|customtools|\d{8}))+$','',name)
    return re.sub(r'^(claude-\w+-\d+)-(\d+)$',r'\1.\2',name)

def family(name):
    return re.sub(r'-\d+(?:\.\d+)*','',name).removesuffix('-preview')

def version(name):
    return tuple(map(int,re.findall(r'\d+',name)))

def closest(name, table):
    if name.startswith('glm-x-preview'):
        name='glm'
    if re.fullmatch(r'gpt-[0-9.]+-codex-(spark|max|mini)',name):
        name=name.rsplit('-',1)[0]
    candidates=[m for m in table if family(m)==family(name)]
    if candidates:
        older=[m for m in candidates if version(m)<=version(name)]
        return max(older or candidates,key=version)
    if name.startswith('gemini-') and re.fullmatch(r'gemini-[0-9.]+-[a-z]+',name):
        return next((m for m in table if m.startswith('gemini-') and m.endswith('-neon')),None)
    return None

class Prices:
    def __init__(self,local,online):
        self.local=local
        self.online=online
        self.live={}
        self.saved=json.loads(Path(__file__).with_name('prices.json').read_text(encoding='utf-8'))['tables']
        self.matches={}

    def lookup(self,model):
        if model not in self.matches:
            self.matches[model]=self.resolve(model)
        return self.matches[model]

    def resolve(self,model):
        name=normalize(model)
        vendor=name.split('-')[0]
        if vendor in URLS and vendor not in self.live:
            table={}
            if self.online:
                try:
                    table=parse(vendor,fetch(vendor))
                except (OSError,HTTPException,ValueError,IndexError):
                    pass
                if not table:
                    print('官网价格读取失败，使用备用价格表：'+vendor,file=sys.stderr)
            self.live[vendor]=table
        live=self.live.get(vendor,{})
        saved={k:tuple(Decimal(x) if x else None for x in v) for k,v in self.saved.get(vendor,{}).items()}
        local={normalize(k):v for k,v in self.local.items() if all(v[:2])}
        for table,kind in ((live,'official'),(saved,'snapshot'),(local,'local')):
            if name in table and all(table[name][:3]):
                return name,table[name],kind
        for table,kind in ((live,'official'),(saved,'snapshot'),(local,'local')):
            key=closest(name,table) if vendor in URLS else None
            if key:
                return key,table[key],kind
        print('未找到可用单价，厂商系列：'+(vendor if vendor in URLS else '其他'),file=sys.stderr)
        return name,self.local.get(model),'local'
