# Renders the landing-page hero loop (public/landing/home/mr-sweep.mp4): an axial sweep through the public Slicer
# MRHead teaching volume, skull base to vertex and back. Run from an empty directory; the site copy was then
# re-encoded with ffmpeg curves=all='0/0 0.07/0 0.2/0.16 1/1', scale 900x900, crf 25.
from pathlib import Path
import gzip, re, json, subprocess
import numpy as np
from PIL import Image

ROOT = Path.cwd()  # outputs land in the current directory
SOURCE = Path(__file__).resolve().parent.parent / 'public/samples/mr-head.nrrd'

def load_nrrd(path):
    blob = path.read_bytes()
    match = re.search(rb'\r?\n\r?\n', blob)
    if not match:
        raise ValueError('Missing NRRD header terminator')
    header = blob[:match.start()].decode('ascii')
    fields = {}
    for line in header.splitlines()[1:]:
        if line and not line.startswith('#') and ':' in line:
            key, value = line.split(':', 1)
            fields[key.strip().lower()] = value.strip()
    types = {'short':'i2', 'short int':'i2', 'int16':'i2', 'int16_t':'i2',
             'ushort':'u2', 'unsigned short':'u2', 'uint16':'u2',
             'uchar':'u1', 'unsigned char':'u1', 'uint8':'u1',
             'char':'i1', 'int':'i4', 'uint':'u4', 'float':'f4', 'double':'f8'}
    dtype = np.dtype(types[fields['type']]).newbyteorder('<' if fields.get('endian','little') == 'little' else '>')
    sizes = tuple(map(int, fields['sizes'].split()))
    payload = blob[match.end():]
    if fields['encoding'].lower() in ('gzip','gz'):
        payload = gzip.decompress(payload)
    elif fields['encoding'].lower() != 'raw':
        raise ValueError('Unsupported encoding: ' + fields['encoding'])
    volume = np.frombuffer(payload, dtype=dtype).reshape(sizes, order='F')
    directions = np.array([list(map(float, x.split(','))) for x in re.findall(r'\(([^)]+)\)', fields['space directions'])])
    return volume, fields, directions

vol, header, dirs = load_nrrd(SOURCE)
spacing = np.linalg.norm(dirs, axis=1)
# Direction vectors are expressed in LPS for this source.
assert header['space'] == 'left-posterior-superior'
axial = int(np.argmax(abs(dirs[:,2]) / spacing))
row = int(np.argmax(abs(dirs[:,1]) / spacing))
col = int(np.argmax(abs(dirs[:,0]) / spacing))
assert len({axial,row,col}) == 3
# Arrange as superior slice index, posterior rows, left columns.
stack = np.transpose(vol, (axial,row,col))
if dirs[axial,2] < 0:
    stack = stack[::-1]
if dirs[row,1] < 0:
    stack = stack[:,::-1]
if dirs[col,0] < 0:
    stack = stack[:,:,::-1]
lo, hi = np.percentile(vol[vol != 0], [1,99.5])
print('Header:', header)
print('Shape:', vol.shape, 'Spacing:', spacing, 'Axes axial,row,col:', axial,row,col)
print('Window:', lo,hi)

def preview_slice(index, size=360):
    a = stack[index].astype(np.float32)
    a = np.clip((a-lo)/(hi-lo),0,1)
    im = Image.fromarray(np.rint(a*255).astype(np.uint8))
    w,h = im.width*spacing[col], im.height*spacing[row]
    scale = size*.84/max(w,h)
    im = im.resize((round(w*scale),round(h*scale)),Image.Resampling.LANCZOS)
    canvas = Image.new('L',(size,size),0)
    canvas.paste(im,((size-im.width)//2,(size-im.height)//2))
    return canvas

if __name__ == '__main__':
    import sys
    if '--preview' in sys.argv:
        indices=np.linspace(0,len(stack)-1,12).round().astype(int)
        out=Image.new('L',(360*4,360*3))
        for n,idx in enumerate(indices):
            out.paste(preview_slice(idx),(n%4*360,n//4*360))
        out.save(ROOT/'mr-orientation-review.png')
        print('Preview superior indices:',indices.tolist())
    else:
        # Superior-order bounds selected after visual review of the full volume.
        start, end = 105.0, 218.0
        frames, fps, canvas_size = 240, 24, 1080
        envelope = stack[int(start):int(end)+1].max(axis=0) > 30
        yy,xx = np.where(envelope)
        y0,y1 = max(0,int(yy.min())-2),min(stack.shape[1],int(yy.max())+3)
        x0,x1 = max(0,int(xx.min())-2),min(stack.shape[2],int(xx.max())+3)
        physical_w = (x1-x0)*spacing[col]
        physical_h = (y1-y0)*spacing[row]
        scale = canvas_size*.84/max(physical_w,physical_h)
        render_size = (round(physical_w*scale),round(physical_h*scale))
        print('Fixed crop xy:',x0,x1,y0,y1,'Physical mm:',physical_w,physical_h,'Render:',render_size,flush=True)

        def frame_at(n):
            position = start + (end-start)*(.5-.5*np.cos(2*np.pi*n/frames))
            low = int(np.floor(position)); fraction = position-low
            a = stack[low,y0:y1,x0:x1].astype(np.float32)*(1-fraction)
            a += stack[min(low+1,len(stack)-1),y0:y1,x0:x1].astype(np.float32)*fraction
            a = np.clip((a-lo)/(hi-lo),0,1)
            im = Image.fromarray(np.rint(a*255).astype(np.uint8))
            im = im.resize(render_size,Image.Resampling.LANCZOS)
            canvas = Image.new('L',(canvas_size,canvas_size),0)
            canvas.paste(im,((canvas_size-im.width)//2,(canvas_size-im.height)//2))
            return canvas

        frame_at(0).save(ROOT/'mr-sweep-poster.webp',lossless=True)
        contact_indices = np.linspace(0,frames-1,8).round().astype(int)
        contact = Image.new('L',(432*4,432*2),0)
        for i,n in enumerate(contact_indices):
            contact.paste(frame_at(int(n)).resize((432,432),Image.Resampling.LANCZOS),(i%4*432,i//4*432))
        contact.save(ROOT/'mr-sweep-contact.png')
        crf=20
        while True:
            args=['ffmpeg','-y','-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','gray',
                  '-video_size','1080x1080','-framerate',str(fps),'-i','pipe:0','-an','-c:v','libx264',
                  '-preset','slow','-crf',str(crf),'-pix_fmt','yuv420p','-movflags','+faststart',str(ROOT/'mr-sweep.mp4')]
            proc = subprocess.Popen(args,stdin=subprocess.PIPE)
            for n in range(frames):
                proc.stdin.write(frame_at(n).tobytes())
            proc.stdin.close()
            if proc.wait() != 0:
                raise RuntimeError('ffmpeg failed')
            size = (ROOT/'mr-sweep.mp4').stat().st_size
            print('Encoded CRF',crf,'bytes',size,flush=True)
            if size < 4_000_000:
                break
            crf+=2
            if crf>40:
                raise RuntimeError('Could not meet size target')
        metadata={'source':str(SOURCE),'source_header':header,'axial_axis_zero_based':axial,
                  'spacing_mm':spacing.tolist(),'fixed_window':[float(lo),float(hi)],
                  'superior_order_slice_bounds':[start,end],'original_axis_indices':[255-start,255-end],
                  'slice_world_z_mm':[116.78569793701172-(255-start),116.78569793701172-(255-end)],
                  'fixed_crop_xy':[x0,x1,y0,y1],'render_size':render_size,'fps':fps,'frames':frames,
                  'duration_seconds':frames/fps,'crf':crf,'file_size_bytes':size,
                  'contact_frame_indices':contact_indices.tolist(),
                  'loop_position_difference_slices':float((end-start)*(.5-.5*np.cos(2*np.pi*(frames-1)/frames)))}
        (ROOT/'mr-render-details.json').write_text(json.dumps(metadata,indent=2)+'\n')
