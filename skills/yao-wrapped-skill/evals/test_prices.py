"""Offline reference and mixed-billing regression fixtures."""
from collections import defaultdict
from decimal import Decimal as D
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from official_prices import Prices, parse
from pricing import bill

class TestPricing(unittest.TestCase):
    def test_tables(self):
        self.assertEqual(parse('glm',"""| Model | Input | Cached Input | Cached Input Storage | Output |
| GLM-9.8 | $2 | $0.2 | Free | $9 |""")['glm-9.8'],(2,9,D('.2'),None))
        self.assertEqual(parse('claude',"""| Model | Base input tokens | 5m cache writes | 1h cache writes | Cache hits and refreshes | Output tokens |
| Claude Opus 9 | $4 | $5 | $8 | $0.2 | $20 |""")['claude-opus-9'],(4,20,D('.2'),5))
        html='## Text {#gemini-4-neon}\nStandard\n<table>1M tokens in USD'
        html+=''.join(f'<tr><th>{k} price</th><td>-</td><td>${n}</td></tr>' for k,n in [('Input',3),('Output',15),('Context caching',0.15)])
        self.assertEqual(parse('gemini',html+'</table>')['gemini-4-neon'],(3,15,D('.15'),None))
        self.assertFalse(parse('gemini','<html>404</html>'))
        self.assertFalse(parse('glm','| GLM-9 | $10 | $1 | $2 |'))

    def test_live(self):
        text="""### Standard pricing data
| Model | Input | Output | Cached input |
| gpt-6-sol | $3 | $16 | $0.3 |
### Fast pricing data
| Model | Input | Output | Cached input |
| gpt-6-sol | $6 | $32 | $0.6 |"""
        with patch('official_prices.fetch',return_value=text) as fetch:
            rates=Prices({},True)
            self.assertEqual(rates.lookup('gpt-6-sol-high')[1],(3,16,D('.3'),None))
            self.assertEqual(rates.lookup('gpt-6.8-sol')[0],'gpt-6-sol')
            fetch.assert_called_once_with('gpt')

    def test_offline(self):
        with patch('official_prices.fetch',side_effect=TimeoutError) as fetch:
            self.assertEqual(Prices({},True).lookup('gemini-4-neon-medium')[2],'snapshot')
            offline=Prices({},False)
            for name,ref in [('glm-x-preview-f','glm-5.4'),('composer','composer-2.5'),
                             ('claude-opus-5-5-high','claude-opus-5.5'),
                             ('gemini-4-hydrogen-tiered-high','gemini-4-hydrogen'),
                             ('deepseek-v4-pro','deepseek-v4-pro')]:
                self.assertEqual(offline.lookup(name)[0],ref)
            self.assertIsNone(offline.lookup('unknown-example')[1])
            fetch.assert_called_once_with('gemini')

    def test_coverage(self):
        detail=dict(metrics={},modelUsage={})
        name='gpt-5.6-sol'
        s=dict(id='codex',tokens=1000000,models=[dict(name=name,tokens=1000000)],
               daily=[dict(date='2026-02-01',tokens=1000000)],detail=detail)
        ledger={('codex','2026-02-01'):[(name,(200000,0,0,0),D('2')),(name,(300000,0,0,0),0)]}
        for _ in range(2):
            bill(s,ledger,Prices({},False),None)
            self.assertEqual(detail['metrics'],dict(costUSD=6,proxyUSD=2,estimateUSD=4))
        ledger['codex','2026-02-01'].append(('alias',(500000,0,0,0),D('1')))
        bill(s,ledger,Prices({},False),None)
        self.assertEqual(detail['metrics'],dict(costUSD=4.5,proxyUSD=3,estimateUSD=1.5))
        s['id']='zcode'
        detail.update(metrics=dict(costUSD=8),_unpriced={'glm-x-preview-f':[0,0,1000000,0]})
        for _ in range(2):
            bill(s,{},Prices({},False),None)
            self.assertEqual(detail['metrics'],dict(costUSD=8.26,nativeUSD=8,estimateUSD=.26))

if __name__=='__main__':
    unittest.main()
