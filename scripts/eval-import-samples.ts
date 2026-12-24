import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph } from 'docx';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import type { Expected } from '../src/server/imports/score';

/** Fictional companies whose files and answers are both written here. */
export type Sample = Expected & { files: Record<string, Uint8Array> };

async function word(lines: string[]) {
  const doc = new Document({ sections: [{ children: lines.map((l) => new Paragraph(l)) }] });
  return new Uint8Array(await Packer.toBuffer(doc));
}
async function sheet(rows: (string | number)[][]) {
  const book = new ExcelJS.Workbook();
  const page = book.addWorksheet('Register');
  rows.forEach((r) => page.addRow(r));
  return new Uint8Array(await book.xlsx.writeBuffer());
}
async function pdf(pages: string[][]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage();
    lines.forEach((l, i) => page.drawText(l, { x: 50, y: 770 - i * 22, size: 11, font }));
  }
  return doc.save();
}
/** The same page as a picture with no text to copy, like a scan. */
async function scan(lines: string[]) {
  const canvas = await import('@napi-rs/canvas').catch(() => null);
  if (!canvas) {
    console.warn('No drawing library here, so the scanned sample is sent as a digital PDF.');
    return pdf([lines]);
  }
  const picture = canvas.createCanvas(1240, 1754);
  const pen = picture.getContext('2d');
  pen.fillStyle = '#fdfcf8';
  pen.fillRect(0, 0, 1240, 1754);
  pen.fillStyle = '#222222';
  pen.font = '26px sans-serif';
  lines.forEach((l, i) => pen.fillText(l, 100, 140 + i * 48));
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(picture.toBuffer('image/png'));
  doc.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  return doc.save();
}

export async function sampleFolders(): Promise<Sample[]> {
  return [
    {
      // Straightforward: everything is in digital files and agrees.
      folder: 'Selasih Trading Sdn. Bhd.',
      files: {
        'Certificate of incorporation.docx': await word([
          'CERTIFICATE OF INCORPORATION OF PRIVATE COMPANY',
          'This is to certify that SELASIH TRADING SDN. BHD., registration no. 201901000011, was incorporated under the Companies Act 2016 on 14/01/2019.',
        ]),
        'Annual return 2025.pdf': await pdf([
          [
            'Annual return as at 14 January 2025',
            'Company: Selasih Trading Sdn. Bhd. (201901000011)',
            'Registered office: 8 Jalan Selasih, 50450 Kuala Lumpur, W.P. Kuala Lumpur, Malaysia',
            'Financial year end: 31 December',
            'Principal activity: wholesale of household goods',
          ],
          [
            'Officers',
            'Director: Aminah binti Yusof, MyKad 780402-14-5566, appointed 14/01/2019',
            'Director: Lee Chong Hin, MyKad 811130-10-5123, appointed 01/07/2021',
            'Secretary: Farid bin Osman, MyKad 700915-08-5231, appointed 14/01/2019',
          ],
        ]),
        'Register of members.xlsx': await sheet([
          ['Selasih Trading Sdn. Bhd., register of members as at 14/01/2025'],
          ['Name', 'MyKad', 'Class', 'Shares', 'Amount paid (RM)', 'Consideration'],
          ['Aminah binti Yusof', '780402145566', 'Ordinary', 60000, 60000, 'Cash'],
          ['Lee Chong Hin', '811130105123', 'Ordinary', 40000, 40000, 'Cash'],
        ]),
      },
      facts: [
        'company name = Selasih Trading Sdn. Bhd.',
        'company registrationNumber = 201901000011',
        'company incorporationDate = 2019-01-14',
        'company financialYearEnd = 12-31',
        'company registeredPostcode = 50450',
        'person Aminah binti Yusof',
        'identity of Aminah binti Yusof = 780402145566',
        'person Lee Chong Hin',
        'identity of Lee Chong Hin = 811130105123',
        'person Farid bin Osman',
        'identity of Farid bin Osman = 700915085231',
        'director Aminah binti Yusof from 2019-01-14',
        'director Lee Chong Hin from 2021-07-01',
        'secretary Farid bin Osman from 2019-01-14',
        'shares Aminah binti Yusof = 60000 Ordinary',
        'shares Lee Chong Hin = 40000 Ordinary',
      ],
    },
    {
      // Older and newer files disagree: the newest wins, and a director has resigned.
      folder: 'Pandan Engineering',
      files: {
        'Form 9 2015.pdf': await pdf([
          [
            'Form 9, certificate of incorporation',
            'PANDAN ENGINEERING SDN. BHD., registration no. 201501000022',
            'Incorporated on 2 March 2015',
            'First registered office: 3 Jalan Lama, 41000 Klang, Selangor, Malaysia',
          ],
        ]),
        'Change of registered office.docx': await word([
          'Notice of change in the registered address',
          'Pandan Engineering Sdn. Bhd. (201501000022)',
          'With effect from 1 June 2023 the registered office is 21 Jalan Pandan Indah, 55100 Kuala Lumpur, W.P. Kuala Lumpur, Malaysia.',
        ]),
        'Minutes 2024.docx': await word([
          'Pandan Engineering Sdn. Bhd., directors resolution dated 30/09/2024',
          'It was noted that Suresh a/l Raman (MyKad 690707-10-5333) resigned as director on 30/09/2024.',
          'He was first appointed on 02/03/2015.',
          'Wong Pei San (MyKad 850816-14-5992) continues as director, appointed 02/03/2015.',
          'The financial year ends on 30 June.',
        ]),
        'Register of members.xlsx': await sheet([
          ['Register of members as at 30/09/2024'],
          ['Name', 'MyKad', 'Class', 'Shares', 'Amount paid (RM)', 'Consideration'],
          ['Wong Pei San', '850816145992', 'Ordinary', 250000, 250000, 'Cash'],
        ]),
      },
      facts: [
        'company name = Pandan Engineering Sdn. Bhd.',
        'company registrationNumber = 201501000022',
        'company incorporationDate = 2015-03-02',
        'company financialYearEnd = 06-30',
        'company registeredPostcode = 55100',
        'person Suresh a/l Raman',
        'identity of Suresh a/l Raman = 690707105333',
        'person Wong Pei San',
        'identity of Wong Pei San = 850816145992',
        'director Suresh a/l Raman from 2015-03-02 to 2024-09-30',
        'director Wong Pei San from 2015-03-02',
        'shares Wong Pei San = 250000 Ordinary',
      ],
    },
    {
      // A scan to look at, a charge, and another company's file in the wrong folder.
      folder: 'Kesum Foods',
      files: {
        'Scan0001.pdf': await scan([
          'CERTIFICATE OF INCORPORATION',
          'KESUM FOODS SDN. BHD.',
          'Registration no. 202201000033',
          'Incorporated on 9 May 2022',
          'Financial year end: 31 March',
          'Sole director: Nurul Huda binti Karim',
          'MyKad 900212-01-5448, appointed 9 May 2022',
        ]),
        'Charge.docx': await word([
          'Kesum Foods Sdn. Bhd. (202201000033), certificate of registration of charge',
          'Registered number of charge: C-0001',
          'Registered on 11/10/2023. Nature: fixed charge over machinery.',
          'Chargee: Bank Contoh Berhad. Amount secured: RM500,000.00',
        ]),
        'Letter.docx': await word([
          'Serai Marine Sdn. Bhd. (201801000044)',
          'Resolution of the directors of Serai Marine Sdn. Bhd. to open a bank account, dated 4 February 2024.',
        ]),
      },
      facts: [
        'company name = Kesum Foods Sdn. Bhd.',
        'company registrationNumber = 202201000033',
        'company incorporationDate = 2022-05-09',
        'company financialYearEnd = 03-31',
        'person Nurul Huda binti Karim',
        'identity of Nurul Huda binti Karim = 900212015448',
        'director Nurul Huda binti Karim from 2022-05-09',
        'charge C-0001 = 500000.00',
      ],
      strays: ['Letter.docx'],
    },
  ];
}
