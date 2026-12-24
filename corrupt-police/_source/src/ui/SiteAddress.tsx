import { Fragment } from 'react';
import { plainSite } from '../lib/route.ts';

/** 학생이 직접 적어 넣을 주소. 길어서 줄이 바뀌면 빗금 뒤에서 바뀌게 한다. */
export function SiteAddress() {
  return plainSite()
    .split('/')
    .map((part, i) => (
      <Fragment key={i}>
        {i > 0 && '/'}
        <wbr />
        <span className="whitespace-nowrap">{part}</span>
      </Fragment>
    ));
}
