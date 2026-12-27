import json,collections as C
from diff import R,T,N,specs,ch,sysv
F=json.load(open('fixstate.json')); MS=('Цвет','Название')
rows=[]  # каждая из 184 строк: group ∈ char/photo/ms/dispute/done/drop
W={}     # решения вручную: (id,field) -> (group, изменения)
def w(i,f,g,**k): W[i,f]=(g,k)
# снятые предложения
w('72.1','Производство','drop',why='У такой же чёрной модели сотрудники страну не вписали. Правка необязательная, не навязываем.')
w('101.1','Название','drop',why='Beige — название оттенка у бренда. По вашему правилу про Dark Green имя не меняем.')
w('243.2','Крой','drop',why='Сотрудники поставили Mid Rise и у второй расцветки. Строки больше не спорят.')
w('280.1','Экологичность','drop',why='Сотрудники добавили такую же строку и белому поло. Значит, она верная.')
w('325.1','Экологичность','drop',why='Сотрудники подтвердили 8% шерсти. Строка больше не спорит с составом.')
w('325.2','Экологичность','drop',why='Сотрудники подтвердили 8% шерсти. Строка больше не спорит с составом.')
for i in('577.1','577.2'): w(i,'Происхождение','drop',why='Так же написано ещё в четырёх карточках (Made in EU). Смысл верный, правка необязательная.')
w('641.2','Модель','done',how='как предлагали',cur='рост 185 см, размер 32 (осталась одна строка)')
w('578.1','Состав','done',how='оставили 100% хлопок',cur='100% хлопок',why='Сотрудники убрали из старого описания «смесовый… хлопка и полиэстера» и оставили 100% хлопок. Вопрос закрыт.')
w('325.1','Состав','done',how='по-своему'); w('325.2','Состав','done',how='по-своему')
w('72.1','Застёжка','char',now='на молнии и кнопке; регулировка — кулиска',basis='На фото 4 молния и металлическая кнопка. У чёрной расцветки этой модели сотрудники уже исправили так же.')
# спорные
for i in('299.1','299.2','299.3','308.1','308.2','315.1','550.1','215.1','186.1','202.1','151.1','346.1','373.1','336.1','340.1','611.1','363.1'):
    for x in F:
        if x['id']==i and (x['decision']=='physical' or (i,x['field']) in(('550.1','Состав'),('151.1','Состав'),('373.1','Ремень'))): w(i,x['field'],'dispute')
w('611.1','Уход','done',how='по-своему')
for x in F:
    k=(x['id'],x['field']); g,c=W.get(k,(None,{})); y=dict(id=x['id'],field=x['field'],was=x['was'],cur=c.get('cur',x['cur']),now=c.get('now',x['now']),basis=c.get('basis',x['basis']),photo=x['photo'],why=c.get('why',''),how=c.get('how',''))
    if x['field']=='Фото':
        if x['state']=='фото изменились': g='done'; y['how']='фото исправлены'
        else: g='photo'
    if not g:
        if x['state']=='уже сделано': g='done'; y['how']='как предлагали'
        elif x['state']=='изменено иначе': g='done'; y['how']='по-своему'
        else: g='ms' if x['field'] in MS else 'char'
    y['group']=g; y['orig']='МойСклад' if x['field'] in MS else 'фото' if x['field']=='Фото' else 'характеристики'; y['orig_decision']=x['decision']; rows.append(y)
# новые правки, которых раньше не было
new=[dict(id=i,field='Детали',was='—',cur='Пояс сэластичный с кулиской, передние и задний карманы.',now='Пояс эластичный с кулиской, передние и задний карманы.',basis='Опечатка в новой строке: «сэластичный».',photo=1,why='',how='',group='char',orig='новое',orig_decision='new') for i in('640.1','640.2','640.3')]
for y in new: assert dict(map(tuple,specs(N[T[y['id']]['handle']])))['Детали']==y['cur']
rows+=new
json.dump(rows,open('rows.json','w'),ensure_ascii=False,indent=1)
if __name__=='__main__':
    print(C.Counter(y['group'] for y in rows)); print(C.Counter((y['orig_decision'],y['orig'],y['group']) for y in rows))
    for g in('char','ms'):
        for y in rows:
            if y['group']==g: print(g,y['id'],y['field'],'|',(y['cur'] or '—')[:60],'→',(y['now'] or 'убрать')[:70])
    # изменения сотрудников вне наших предложений
    k={(y['id'],y['field']) for y in rows}; e=[(R[h]['id'],a,b,c) for h,d in ch.items() for a,b,c in d if (R[h]['id'],a) not in k]; print('изменений вне наших строк',len(e))
