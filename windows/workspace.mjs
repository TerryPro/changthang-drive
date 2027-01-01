import {mkdtemp,mkdir,realpath,rm} from 'node:fs/promises';
import path from 'node:path';

// EXE builds can contain private music and meshes. Keep staging per-run and
// clean up only the fresh, verified child directory, even after a failed build.
export async function workspace(parent,prefix){
  await mkdir(parent,{recursive:true});
  const root=await realpath(parent);
  const dir=await mkdtemp(path.join(root,prefix));
  return {dir,async clean(){
    const resolved=await realpath(dir);
    if(resolved!==dir||path.dirname(dir)!==root||!path.basename(dir).startsWith(prefix))
      throw Error('Unexpected build workspace path');
    await rm(resolved,{recursive:true,maxRetries:5,retryDelay:400});
  }};
}
