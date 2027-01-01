// Shared by the lightweight launcher and the in-drive settings panel.
// A collection only filters the catalogue. The route's alignment still owns
// its terrain, distance model and save slot.
import {options} from './preferences.js';

const primary={survey:'实景探索',free:'自由探索'};
const archive=['highlights','classic','geo'];
const picks={
  lake:'classic',tanggula:'classic',glacier:'classic',
  g318:'highlights',g219:'highlights',namco:'highlights',everest:'highlights',
};

export function bookRoutes(book,mode,catalogue){
  if(book==='free'){
    return Object.entries(picks).map(([id,alignment])=>({
      alignment,route:catalogue(alignment).find(r=>r.id===id)
    }));
  }
  const alignment=book==='survey'?mode:book;
  return catalogue(alignment).map(route=>({alignment,route}));
}

export function createRoutePicker(container,alignment,id,fromLibrary,onChange){
  const legacy=archive.includes(alignment);
  let main=legacy?'free':'survey';
  let section=legacy?alignment:'highlights';
  const initial=legacy&&(fromLibrary||picks[id]!==alignment)?section:main;
  let book;
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.className='library-toggle';
  toggle.onclick=()=>{
    select(archive.includes(book)?main:section);
    toggle.focus({preventScroll:true});
  };

  function select(next){
    const history=archive.includes(next);
    if(history) section=next;
    else main=next;
    if(!book||history!==archive.includes(book)){
      const tabs=(history?archive:Object.keys(primary)).map(key=>{
        const button=document.createElement('button');
        button.type='button';
        button.dataset.book=key;
        button.textContent=primary[key]??options.alignment.values[key];
        button.onclick=()=>{
          if(book!==key)select(key);
          button.focus({preventScroll:true});
        };
        return button;
      });
      const icon=history?'M20 12H4m7-7-7 7 7 7':'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2';
      toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icon+'"/></svg>'+(history?'返回分类':'历史路线库');
      container.replaceChildren(...tabs,toggle);
      container.classList.toggle('in-library',history);
      container.setAttribute('aria-label',history?'历史路线库':'探索分类');
    }
    book=next;
    for(const button of container.querySelectorAll('[data-book]'))
      button.setAttribute('aria-pressed',String(button.dataset.book===book));
    onChange(book,history);
  }
  select(initial);
  return {
    get inLibrary(){return archive.includes(book)},
    back(){if(archive.includes(book))select(main)},
    reset(){if(book!==initial)select(initial)},
  };
}
