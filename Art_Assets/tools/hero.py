"""Run from Art_Assets with the bundled Python, Pillow and NumPy."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W=Path('work/hero')
D=Path('delivery/hero_v01')
dirs=[D/x for x in ['01_人物基準圖','02_行走逐格原圖','03_行走完整圖集','04_遊戲用256尺寸','05_人物美術總覽']]
for d in dirs: d.mkdir(parents=True,exist_ok=True)
names=['base_'+i for i in ('front','back','right','front_right','back_right')]+[f'walk_right_{i:02}' for i in range(1,9)]
def cell(src,n,col,row):
    im=Image.open(W/(src+'.png'))
    x,y=n%col,n//col
    return im.crop(tuple(round(t) for t in (x*im.width/col,y*im.height/row,(x+1)*im.width/col,(y+1)*im.height/row)))

def align(im,hip,scale):
    # Limit matte to the contiguous silhouette, retaining soft boundary pixels.
    a=im.getchannel('A')
    mask=a.point(lambda v:255 if v>119 else 0)
    ImageDraw.floodfill(mask,(hip,int(im.height*.4)),128)
    keep=mask.point(lambda v:255 if v==128 else 0).filter(ImageFilter.MaxFilter(5))
    assert keep.getbbox()
    a=Image.composite(a.point(lambda v:round(max(0,min(1,(v-22)/217))*255)),Image.new('L',im.size),keep)
    im.putalpha(a)
    if scale!=1:
        im=im.resize(tuple(round(i*scale) for i in im.size),Image.Resampling.LANCZOS)
        im.putalpha(im.getchannel('A').point(lambda v:v if v>8 else 0))
    bottom=im.getchannel('A').point(lambda v:255 if v>120 else 0).getbbox()[3]-1
    out=Image.new('RGBA',(512,512))
    out.alpha_composite(im,(256-round(hip*scale),471-bottom))
    return out

# The hip landmarks are in each source cell, not silhouette centers.
frames=[align(cell('views',i,2,2),x,.73) for i,x in enumerate([340,291,363,294])]
frames.insert(2,align(cell('side',0,1,1),647,.35))
frames.extend(align(cell('bob',i,4,2),x,1) for i,x in enumerate([232,232,231,232,232,232,231,232]))
def strip(seq):
    size=seq[0].width
    out=Image.new('RGBA',(size*len(seq),size))
    for i,im in enumerate(seq):out.paste(im,(i*size,0))
    return out
def small(im,n):return im.resize((n,n),Image.Resampling.LANCZOS)
for n in [512,256]:
    seq=frames if n==512 else [small(im,n) for im in frames]
    for i,im in enumerate(seq+[strip(seq[5:])]):
        name=(names+['walk_right_sheet'])[i]
        folder=dirs[3 if n==256 else 0 if i<5 else 1 if i<13 else 2]
        im.save(folder/f'hero_{name}_{n}.png')
# Character guide
ink='#142c49'
paper='#fbf6e9'
gold='#f6c568'
board=Image.new('RGBA',(2100,1420),paper)
g=ImageDraw.Draw(board)
def label(x,y,s,size,color=ink,anchor='lm',latin=False):
    font=ImageFont.truetype('C:/Windows/Fonts/'+('segoeuib.ttf' if latin else 'msjhbd.ttc'),size)
    g.text((x,y),s,fill=color,font=font,anchor=anchor)
g.rectangle((0,0,2100,176),fill=ink)
g.rectangle((0,174,2100,180),fill=gold)
label(80,86,'草原冒險者',72,paper)
label(504,94,'主角造型與步態',35,gold)
label(2020,90,'PYTHON  /  ADVENTURE     +     01',30,paper,'rm',True)
def section(y,no,title,info):
    label(80,y,no,35,'#b14b36',latin=True)
    label(162,y,title,38)
    label(2020,y,info,26,'#425772','rm')
section(250,'01','站立視角','五向造型     /     向左使用水平鏡像')
for i,(j,s) in enumerate(zip([0,3,2,4,1],['正面','右前方','右側面','右後方','背面'])):
    x=282+i*384
    g.line((x-145,710,x+145,710),'#c9b895',3)
    board.alpha_composite(frames[j],(x-256,238))
    label(x,760,s,30,anchor='mm')
g.rectangle((0,820,2100,1419),fill='#e4edf0')
section(885,'02','向右行走','近側腳先著地     /     八格循環')
for i,im in enumerate(frames[5:]):
    x=186+247*i
    g.line((x-106,1250,x+106,1250),'#94afbc',3)
    board.alpha_composite(small(im,355),(x-177,923))
    label(x,1318,f'{i+1:02}   '+['著地','承重','通過','抬升'][i%4],29,ink,'mm')
board.save(dirs[4]/'hero_overview.png')
board.resize((1050,710),Image.Resampling.LANCZOS).save(W/'overview.png')
