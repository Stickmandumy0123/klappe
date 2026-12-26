import subprocess,sys
W,H=640,360
def make(name,fps,n,tint):
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(fps),'-i','-','-f','lavfi','-i',f"aevalsrc='0.6*sin(2*PI*880*t)*lt(mod(t,1),0.05)':s=48000:d={n/fps}",'-c:v','libx264','-crf','14','-g',str(fps*2),'-bf','2','-pix_fmt','yuv420p','-c:a','aac','-shortest',name],stdin=subprocess.PIPE)
    cell=W//10
    for i in range(n):
        code=b''.join((b'\xff\xff\xff' if i>>b&1 else b'\x00\x00\x00')*cell for b in range(10))
        body=bytes(tint)*W
        p.stdin.write(code*120+body*(H-120))
    p.stdin.close(); p.wait()
make('a.mp4',30,300,(200,60,40)); make('b.mp4',60,360,(40,90,200))
