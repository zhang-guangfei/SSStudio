"""在单独目录重跑本次提取脚本，对比当前交付数据。运行前需要 uv 和可用的固定依赖。"""
import argparse,os,sys,subprocess,hashlib,tempfile
from pathlib import Path
BASE=Path(__file__).resolve().parents[1]
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',type=Path,nargs='?',default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    parser.add_argument('--offline',action='store_true',help='仅使用已有 uv 缓存')
    parser.add_argument('--out',type=Path,help='新建输出目录，默认在专题目录旁创建独立子目录')
    args=parser.parse_args()
    game=args.game.resolve(strict=True)
    parent=(args.out if args.out else BASE.parent).resolve()
    if parent.is_relative_to(game):parser.error('output must be outside game installation')
    if args.out:
        folder=parent
        folder.mkdir(parents=True,exist_ok=False)
    else:folder=Path(tempfile.mkdtemp(prefix='SSStudio-check-',dir=parent))
    print('Results:',folder,flush=True)
    env={**os.environ,'PYTHONDONTWRITEBYTECODE':'1','PYTHONIOENCODING':'utf-8'}
    for stem in ['native','flow','check_flow','contracts','lifecycle','sampling','card_validation','reach','catalog_check']:
        cmd=['uv','run']+(['--offline']if args.offline else [])+['--script',str(BASE/'tools'/(stem+'.py')),str(game),'--out',str(folder)]
        print('Running',stem,flush=True)
        r=subprocess.run(cmd,env=env,stdout=subprocess.PIPE)
        if r.returncode:
            print(r.stdout.decode('utf-8',errors='replace')[-1200:])
            raise SystemExit(r.returncode)
    expected={p.name for p in (BASE/'data').glob('*') if p.is_file() and p.name not in {
        'inputs.json','panels.json','catalog-inputs.json','lab-tests.json','compare-tests.json','acceptance.csv','browser-tests.json'}}
    actual={p.name for p in folder.iterdir() if p.is_file()}
    failed=sorted(expected^actual | {k for k in actual&expected if digest(folder/k)!=digest(BASE/'data'/k)})
    print('Compared',len(expected),'files. Differences:',failed)
    if failed:sys.exit(1)
