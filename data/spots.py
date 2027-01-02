# 시계에 보낼 장소 이름과 좌표만 모아 server/spots.txt로 만든다. 한 줄에 번호, 종류, 위도, 경도, 이름을 탭으로 나눠 적는다.
# build.py와 tubes.py가 끝날 때 실행하고, daily.json이나 marts.json을 새로 만들면 직접 실행한다.
import json

STORE = {'편의점': 'conv', '슈퍼마켓': 'mart', '할인점': 'mart', '드럭스토어': 'drug', '약국': 'drug'}


def main():
    read = lambda name: json.load(open(f'app/{name}.json'))
    marts = read('marts')
    rows = [(p['id'], p['c'], *p['g'], p['k']) for p in [*read('places'), *read('tubes')['places']]]
    for pid, name, kind, ja, lat, lng, *_ in read('daily'):
        rows.append((pid, STORE[kind], lat, lng, marts[pid]['k'] if pid in marts else name if name != kind else ja))
    open('server/spots.txt', 'w').write('\n'.join('\t'.join(map(str, row)) for row in rows) + '\n')
    print(len(rows), '곳을 server/spots.txt에 적음')


if __name__ == '__main__':
    main()
