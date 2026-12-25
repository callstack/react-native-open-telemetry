import {scenario} from '../harness/scenario';

export default scenario(
  'network-no-double-span',
  async ({echoUrl}) => {
    if (!echoUrl) throw new Error('network-no-double-span needs ctx.echoUrl');
    const response = await fetch(echoUrl, {method: 'POST'});
    await response.text();
    await new Promise(resolve => {
      const xhr = new XMLHttpRequest();
      xhr.addEventListener('loadend', resolve);
      xhr.open('POST', echoUrl);
      xhr.send();
    });
  },
  {runners: ['e2e']},
);
