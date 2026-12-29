"""Extract official on-demand SKUs. Cache the large catalogs under .local/."""
import csv, json, subprocess, datetime
from pathlib import Path

items = {'AmazonECS':{'2UEYQ47XUEYYFHF4':'vcpu','AEFDYQZUX9UPNTBJ':'ram'},'AmazonEC2':{'THXMTZ5DAXEGEMDC':'ec2','FJRJF7DYJ65UXC5J':'ebs'},
         'AmazonRDS':{'EUB2TY64HUX6WPJS':'db4','R9QYTXZBDBN32M2M':'db8','SD53GJQ84674UT5X':'db16','Q5MQZDVG8MCN79BP':'db32','PBD7R4387HUG66BN':'rds','KX4PWCHFA8B8HFRN':'multi',
                      'WUJQNDPMFFXMBTAZ':'storage','76QZ3RFK75ZTYQZE':'multi_storage'}}
def main():
    result={'region':'sa-east-1','captured':str(datetime.date.today()),'quotes':{}}
    for service,skus in items.items():
        path=Path('.local',service+'.csv')
        base='https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/'+service+'/'
        if not path.exists():
            subprocess.run(['curl','-fsSL',base+'current/sa-east-1/index.csv','-o',path],check=True)
        with path.open() as f:
            header=dict(next(csv.reader(f)) for _ in range(5))
            for row in csv.DictReader(f):
                if row['SKU'] in skus and row['TermType']=='OnDemand':
                    result['quotes'][skus[row['SKU']]]=dict(
                        sku=row['SKU'],usd=float(row['PricePerUnit']),unit=row['Unit'],
                        description=row['PriceDescription'],effective=row['EffectiveDate'],
                        published=header['Publication Date'],
                        url=base+header['Version']+'/sa-east-1/index.csv')
    if len(result['quotes'])!=12:
        raise ValueError('Recheck SKU selection')
    Path('results/aws.json').write_text(json.dumps(result,indent=2)+'\n')

if __name__=='__main__':
    main()
