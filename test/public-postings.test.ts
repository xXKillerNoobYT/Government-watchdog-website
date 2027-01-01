// @vitest-environment jsdom
import {expect,it} from 'vitest';
import type {Edition,Meeting,Source} from '../src/ui/public-edition';
import {renderMeetingReader} from '../src/ui/public-meeting-reader';

const platforms = ['Website','Facebook','Instagram','X'];
const posts: Source[] = platforms.map((platform,i)=>({
  platform,issuer:'Example council',posted:'2014-04-01',version:'version-'+i,crossPost:'1',
  account:'Office of public notices '+ 'NorthFork'.repeat(21),
  location:{kind:'post',href:'https://example.invalid/post-'+i},
  supports:i===1?'Lists 7 pm':'Lists 6 pm',
}));
const meeting: Meeting = {
  id:'one',boardId:'board',kind:'Special',status:'Announced',date:'2014-05-03',
  title:'Park works',items:[],changes:[],gaps:['Start times disagree. Confirmation pending.'],sources:posts,
};
const edition: Edition = {
  verified:'2027-01-01',
  boards:[{id:'board',area:'alpine',name:'Parks',formerNames:[],gaps:[],coverage:'From 2014',
    channels:[{current:false,platform:'X',label:'Former account',period:'2014',href:'https://example.invalid/old'}]}],
  meetings:[meeting,{...meeting,id:'two',status:'Cancelled',gaps:[],sources:[{...posts[0],crossPost:undefined}],
    changes:[{date:'2014-05-02',text:'Cancellation announced',sources:[{...posts[0],crossPost:undefined}]}]}],
};

it.each(['simple','kanban'])('keeps announcements and cancellations separate in %s',mode=>{
  const mount=document.createElement('div');
  document.body.append(mount);
  try{
    const board='#/meetings/'+mode+'/alpine/board';
    renderMeetingReader(mount,board,edition);
    expect(mount.querySelectorAll('article.wd-story')).toHaveLength(2);
    expect(mount.textContent).toContain('Former official channels');
    expect(mount.querySelectorAll('.wd-postings')).toHaveLength(1);
    renderMeetingReader(mount,board+'/one',edition);
    expect(document.activeElement).toBe(mount.querySelector('h1'));
    expect(mount.textContent).toContain('Agenda not yet located');
    expect(mount.textContent).toContain('Start times disagree');
    expect(mount.textContent).toContain('Lists 7 pm');
    expect(mount.textContent).toContain('Lists 6 pm');
    const links=mount.querySelectorAll<HTMLAnchorElement>('.wd-postings a');
    expect(links).toHaveLength(4);
    links.forEach((a,i)=>{
      expect(a.href).toBe('https://example.invalid/post-'+i);
      expect(a.textContent).toBe(platforms[i]);
      expect(a.tabIndex).toBe(0);
      a.focus();
      expect(document.activeElement).toBe(a);
      expect(a.getAttribute('aria-label')).toContain(posts[i].account);
    });
    renderMeetingReader(mount,board+'/two',edition);
    expect(mount.textContent).toContain('Cancellation announced');
    expect(mount.textContent).not.toContain('Agenda not yet located');
    expect(mount.querySelector('.wd-postings')).toBeNull();
    const packet: Source = {platform:'PDF',issuer:'Parks',supports:'Revised packet',
      location:{kind:'page',href:'https://example.invalid/packet.pdf',page:9}};
    const revised: Meeting = {...meeting,status:'Scheduled',
      changes:[{date:'2014-05-02',text:'Revised notice',sources:[packet]}],
      items:[{id:'trail',title:'Trail works',label:'4',evidence:[packet]}]};
    renderMeetingReader(mount,board+'/one',{...edition,meetings:[revised]});
    expect(mount.textContent).toContain('Revised notice');
    expect(mount.querySelector('a[href="https://example.invalid/packet.pdf#page=9"]')).toBeTruthy();
    expect(mount.textContent).not.toContain('Agenda not yet located');
    expect(mount.querySelectorAll('.wd-postings a')).toHaveLength(4);
  }finally{mount.remove();}
});
